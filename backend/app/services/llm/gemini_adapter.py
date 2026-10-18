from collections.abc import AsyncGenerator

import google.generativeai as genai

from app.services.llm.motores import Adaptador, FichaDeMotor, primera_con


class GeminiAdapter:
    def __init__(self, ficha: FichaDeMotor | None = None) -> None:
        # Modelo, clave y tiempo salen de la ficha del motor (`motores.py`). Sin
        # ficha, la primera declarada con este adaptador. La clave es la misma que
        # usa el sondeo de `/llm/health`: hasta el 2026-10-17 el sondeo probaba
        # también `LLM_API_KEY` y este adaptador solo `GEMINI_API_KEY`, y el chip
        # decía «listo» con un adaptador sin clave.
        self.ficha = ficha or primera_con(Adaptador.SDK_DE_GEMINI)
        genai.configure(api_key=self.ficha.clave_efectiva())
        # Note: `system_instruction` is configured per-request via a fresh
        # GenerativeModel constructor inside generate_stream because the
        # google-generativeai SDK binds it at model-construction time, not
        # per-call. Building a transient model is cheap (it's a config
        # object, not a connection).
        self._timeout = self.ficha.tiempo_de_espera_efectivo_ms() / 1000  # convert to seconds
        # Un solo sitio para el nombre: el que se pide al SDK es el que se
        # registra (T-1). Antes el chat grababa `LLM_MODEL` mientras este
        # adaptador pedía `GEMINI_MODEL`.
        self._model = self.ficha.modelo_efectivo()

    @property
    def model_name(self) -> str:
        """El modelo de la ficha (`GEMINI_MODEL` en la de Gemini): es el que responde."""
        return self._model

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        generation_config = {}
        if self.ficha.tope_de_respuesta:
            generation_config["max_output_tokens"] = self.ficha.tope_de_respuesta
        if config:
            if "temperature" in config:
                generation_config["temperature"] = config["temperature"]
            if "max_output_tokens" in config:
                generation_config["max_output_tokens"] = config["max_output_tokens"]

        # Build a model bound to the system_prompt for this call. Without
        # this, the legacy fallback path silently DROPS the system prompt,
        # which carries Mabel's identity guardrails and check-in summary
        # instructions — the model could disclose "I am Gemini" or ignore
        # guardrails framing entirely. Mandatory per project convention:
        # "Never expose Google/Gemini identity. Mabel IA is the only
        # identity".
        model = genai.GenerativeModel(
            model_name=self._model,
            system_instruction=system_prompt if system_prompt else None,
        )

        # Build Gemini contents format
        contents = []
        for msg in messages:
            role = "model" if msg["role"] == "assistant" else "user"
            contents.append({"role": role, "parts": [msg["content"]]})

        try:
            response = await model.generate_content_async(
                contents,
                generation_config=genai.GenerationConfig(**generation_config) if generation_config else None,
                stream=True,
                request_options={"timeout": self._timeout},
            )

            async for chunk in response:
                # Gemini emits `usage_metadata` on chunks; the final chunk
                # carries the cumulative prompt/candidate token counts. We
                # overwrite on each chunk so the LAST observed value wins
                # (cumulative, not delta).
                if usage_sink is not None:
                    usage_meta = getattr(chunk, "usage_metadata", None)
                    if usage_meta is not None:
                        prompt_count = getattr(usage_meta, "prompt_token_count", None)
                        candidates_count = getattr(usage_meta, "candidates_token_count", None)
                        if prompt_count is not None:
                            usage_sink["prompt_tokens"] = int(prompt_count)
                        if candidates_count is not None:
                            usage_sink["completion_tokens"] = int(candidates_count)
                if chunk.text:
                    yield chunk.text

        except Exception as e:
            raise ValueError(f"LLM_ERROR: {e}") from e
