from collections.abc import AsyncGenerator
from typing import Protocol


class LLMProvider(Protocol):
    @property
    def model_name(self) -> str:
        """El modelo que responde de verdad a cada llamada.

        Es lo que el chat graba en `messages.meta.model` (T-1, 2026-09-26).
        Hasta entonces se grababa `settings.LLM_MODEL` sin mirar qué adaptador
        había respondido, y mientras el proveedor activo fue Gemini 255 de 300
        respuestas de producción se atribuyeron al fine-tune.

        Sin valor por defecto a propósito: un adaptador que no lo declare tiene
        que fallar al guardar, no grabar en silencio un nombre plausible y
        falso, que es justo el defecto que esto corrige.
        """
        ...

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        """Stream tokens from the underlying LLM.

        When ``usage_sink`` is provided, the adapter MUST populate it with
        token usage information once available (typically in the final
        stream chunk). Expected keys:

        - ``prompt_tokens`` (int): tokens consumed by the prompt.
        - ``completion_tokens`` (int): tokens produced by the model.

        Callers that don't need usage stats can omit ``usage_sink``;
        adapters MUST treat it as best-effort and never raise if the
        underlying provider doesn't expose usage.
        """
        ...
