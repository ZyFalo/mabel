// ═══════════════════════════════════════════════════════
// ANIMACIONES DE MABEL AVATAR
// Archivo: animaciones.js
// ═══════════════════════════════════════════════════════


// ─────────────────────────────────────────────────────
// 1. RUTAS DE TODAS LAS CAPAS SVG
// ─────────────────────────────────────────────────────
  var CAPAS = [
  { id: "capa-cara", ruta: "capasAvatar/Cara/cara.svg" },
  { id: "capa-ojo-izq", ruta: "capasAvatar/Ojos/ojoIzq.svg" },
  { id: "capa-ojo-der", ruta: "capasAvatar/Ojos/ojoDer.svg" },
  { id: "capa-ceja-der", ruta: "capasAvatar/Cejas/cejaDer.svg"    },
  { id: "capa-ceja-izq", ruta: "capasAvatar/Cejas/cejaIzq.svg"    },
  { id: "capa-bata",     ruta: "capasAvatar/Bata/bata.svg"       },
  { id: "capa-pelo",     ruta: "capasAvatar/Pelo/pelo.svg"        },      
  { id: "capa-nariz",    ruta: "capasAvatar/Nariz/nariz.svg"      },    
  { id: "capa-boca",     ruta: "capasAvatar/Boca/boca.svg"        },

];



// ─────────────────────────────────────────────────────
// 2. RUTAS DE LAS BOCAS
// ─────────────────────────────────────────────────────
var BOCA = {
  neutral:    "capasAvatar/Boca/boca.svg",
  a:          "capasAvatar/Boca/BocaA.svg",
  e:          "capasAvatar/Boca/BocaE.svg",
  i:          "capasAvatar/Boca/BocaI.svg",
  o:          "capasAvatar/Boca/BocaO.svg",
  u:          "capasAvatar/Boca/BocaU.svg",
  sonrisa:    "capasAvatar/Boca/sonrisa.svg",
  triste:     "capasAvatar/Boca/triste.svg",
  escuchando: "capasAvatar/Boca/boca.svg",
  pensando:   "capasAvatar/Boca/boca.svg",
};

// ─────────────────────────────────────────────────────
// 3. FUNCIÓN PARA CARGAR SVG COMO TEXTO INLINE
// Esto evita que el navegador bloquee los SVG externos
// ─────────────────────────────────────────────────────
function cargarSVG(ruta, callback) {
  // fetch descarga el archivo como texto
  fetch(ruta)
    .then(function(respuesta) {
      return respuesta.text(); // Lo convierte a texto
    })
    .then(function(textoSVG) {
      callback(textoSVG); // Llama la función con el SVG listo
    })
    .catch(function(error) {
      console.error("Error cargando: " + ruta, error);
    });
}

// ─────────────────────────────────────────────────────
// 4. CARGAR TODAS LAS CAPAS AL INICIO
// Reemplaza los div vacíos con el SVG real
// ─────────────────────────────────────────────────────
function cargarTodasLasCapas() {
  // Recorremos cada capa y la cargamos
  for (var i = 0; i < CAPAS.length; i++) {
    (function(capa) { // Función inmediata para capturar la variable
      cargarSVG(capa.ruta, function(textoSVG) {
        var div = document.getElementById(capa.id);
        if (div) {
          div.innerHTML = textoSVG; // Ponemos el SVG adentro del div
          // Hacemos que el SVG ocupe todo el espacio del div
          var svg = div.querySelector("svg");
          if (svg) {
            svg.style.width  = "100%";
            svg.style.height = "100%";
            svg.style.position = "absolute";
            svg.style.top  = "0";
            svg.style.left = "0";
          }
        }
      });
    })(CAPAS[i]);
  }
}

// ─────────────────────────────────────────────────────
// 5. FUNCIÓN PARA CAMBIAR LA BOCA (también inline)
// ─────────────────────────────────────────────────────
function cambiarBoca(nombreBoca) {
  var ruta = BOCA[nombreBoca] || BOCA.neutral;
  cargarSVG(ruta, function(textoSVG) {
    var div = document.getElementById("capa-boca");
    if (div) {
      div.innerHTML = textoSVG;
      var svg = div.querySelector("svg");
      if (svg) {
        svg.style.width    = "100%";
        svg.style.height   = "100%";
        svg.style.position = "absolute";
        svg.style.top      = "0";
        svg.style.left     = "0";
      }
    }
  });
}

// ─────────────────────────────────────────────────────
// 6. EMOCIONES
// ─────────────────────────────────────────────────────
var EMOCIONES = {
  neutral:  { label:"Neutral",    browsY:0,  browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1,    boca:"neutral"    },
  listening:{ label:"Escuchando", browsY:-4, browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1.05, boca:"escuchando" },
  happy:    { label:"Feliz",      browsY:-7, browsRotDer:-2, browsRotIzq:2,  eyeScaleY:1.1,  boca:"sonrisa"    },
  sad:      { label:"Triste",     browsY:6,  browsRotDer:5,  browsRotIzq:-5, eyeScaleY:0.75, boca:"triste"     },
  thinking: { label:"Pensando",   browsY:-3, browsRotDer:4,  browsRotIzq:0,  eyeScaleY:0.9,  boca:"pensando"   },
  speaking: { label:"Hablando",   browsY:0,  browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1,    boca:"neutral"    },
};

// ─────────────────────────────────────────────────────
// 7. PALABRAS CLAVE PARA DETECTAR EMOCIÓN
// ─────────────────────────────────────────────────────
var PALABRAS_CLAVE = {
  sad:      /(triste|lo siento|comprendo tu dolor|es difícil|pena|duele)/i,
  happy:    /(qué bueno|me alegra|excelente|genial|maravilloso|eso es positivo)/i,
  thinking: /(déjame pensar|interesante|analicemos|reflexiona|considera)/i,
  listening:/(cuéntame|te escucho|entiendo|sigue|cómo te sientes|qué pasó)/i,
};

function detectarEmocion(texto) {
  for (var emocion in PALABRAS_CLAVE) {
    if (PALABRAS_CLAVE[emocion].test(texto)) return emocion;
  }
  return "neutral";
}

// ─────────────────────────────────────────────────────
// 8. ELEMENTOS DEL HTML
// ─────────────────────────────────────────────────────
var capaCejaDer  = document.getElementById("capa-ceja-der");
var capaCejaIzq  = document.getElementById("capa-ceja-izq");
var capaOjoDer   = document.getElementById("capa-ojo-der");
var capaOjoIzq   = document.getElementById("capa-ojo-izq");
var moodLabel    = document.getElementById("moodLabel");
var historial    = document.getElementById("historial");
var inputUsuario = document.getElementById("inputUsuario");
var btnMic       = document.getElementById("btnMic");

// ─────────────────────────────────────────────────────
// 9. VARIABLES DE CONTROL
// ─────────────────────────────────────────────────────
var emocionActual = "neutral";
var timerParpadeo = null;
var timerLipSync  = null;
var indiceFonema  = 0;
var micActivo     = false;
var reconocedor   = null;

// ─────────────────────────────────────────────────────
// 10. CAMBIAR EMOCIÓN
// ─────────────────────────────────────────────────────
function cambiarRespiracion(estado) {

  var avatar = document.getElementById("avatarScene");

  if (!avatar) return;

  avatar.classList.remove(
    "avatar-idle",
    "avatar-listening",
    "avatar-thinking",
    "avatar-speaking"
  );

  switch (estado) {

    case "listening":
      avatar.classList.add("avatar-listening");
      break;

    case "thinking":
      avatar.classList.add("avatar-thinking");
      break;

    case "speaking":
      avatar.classList.add("avatar-speaking");
      break;

    default:
      avatar.classList.add("avatar-idle");
      break;
  }
}

function setMood(emocion) {
  if (!EMOCIONES[emocion]) return;
  emocionActual = emocion;
  var datos = EMOCIONES[emocion];

  // Mover cejas
  var movY = (datos.browsY / 1173) * 100;
  capaCejaDer.style.transform = "translateY(" + movY + "%) rotate(" + datos.browsRotDer + "deg)";
  capaCejaIzq.style.transform = "translateY(" + movY + "%) rotate(" + datos.browsRotIzq + "deg)";
  capaCejaDer.style.transformOrigin = "70% 20%";
  capaCejaIzq.style.transformOrigin = "30% 20%";

  // Escalar ojos
  capaOjoDer.style.transform = "scaleY(" + datos.eyeScaleY + ")";
  capaOjoIzq.style.transform = "scaleY(" + datos.eyeScaleY + ")";
  capaOjoDer.style.transformOrigin = "50% 30%";
  capaOjoIzq.style.transformOrigin = "50% 30%";

  // Cambiar boca
  if (emocion === "speaking") {
    iniciarLipSync();
  } else {
    detenerLipSync();
    cambiarBoca(datos.boca);
  }

  // Actualizar etiqueta
  moodLabel.textContent = datos.label;
}

// ─────────────────────────────────────────────────────
// 11. PARPADEO AUTOMÁTICO
// ─────────────────────────────────────────────────────
function programarParpadeo() {

  var espera = 2500 + Math.random() * 3000;

  timerParpadeo = setTimeout(function() {

    var ojoIzq = document.querySelector("#capa-ojo-izq svg");
    var ojoDer = document.querySelector("#capa-ojo-der svg");

    if (ojoIzq) ojoIzq.style.opacity = "0";
    if (ojoDer) ojoDer.style.opacity = "0";

    setTimeout(function() {

      if (ojoIzq) ojoIzq.style.opacity = "1";
      if (ojoDer) ojoDer.style.opacity = "1";

      programarParpadeo();

    }, 120);

  }, espera);
}

// ─────────────────────────────────────────────────────
// 12. LIP SYNC
// ─────────────────────────────────────────────────────
var VOCALES = ["a", "e", "i", "o", "u", "neutral", "neutral"];

function iniciarLipSync() {
  detenerLipSync();
  indiceFonema = 0;
  timerLipSync = setInterval(function() {
    cambiarBoca(VOCALES[indiceFonema % VOCALES.length]);
    indiceFonema++;
  }, 130);
}

function detenerLipSync() {
  clearInterval(timerLipSync);
  cambiarBoca("neutral");
}

// ─────────────────────────────────────────────────────
// 13. AGREGAR MENSAJES AL CHAT
// ─────────────────────────────────────────────────────
function agregarMensaje(texto, tipo) {
  var div = document.createElement("div");
  div.className = "mensaje " + tipo;
  div.textContent = texto;
  historial.appendChild(div);
  historial.scrollTop = historial.scrollHeight;
  return div;
}

// ─────────────────────────────────────────────────────
// 14. MABEL HABLA
// ─────────────────────────────────────────────────────
function mabelHablar(texto) {
  if (!("speechSynthesis" in window)) return;
  var emocionDetectada = detectarEmocion(texto);
  setMood("speaking");

  var voz = new SpeechSynthesisUtterance(texto);
  voz.lang  = "es-CO";
  voz.rate  = 0.95;
  voz.pitch = 1.08;

  function elegirVoz() {
    var voces = speechSynthesis.getVoices();
    for (var i = 0; i < voces.length; i++) {
      if (voces[i].lang.startsWith("es")) { voz.voice = voces[i]; break; }
    }
  }
  elegirVoz();
  speechSynthesis.onvoiceschanged = elegirVoz;

  voz.onend = function() {
    detenerLipSync();
    setMood(emocionDetectada);
    setTimeout(function() { setMood("neutral"); }, 2500);
  };
  voz.onerror = function() { detenerLipSync(); setMood("neutral"); };

  speechSynthesis.cancel();
  speechSynthesis.speak(voz);
}

// ─────────────────────────────────────────────────────
// 15. ENVIAR MENSAJE Y LLAMAR AL LLM
// ─────────────────────────────────────────────────────
function enviarMensaje() {
  var texto = inputUsuario.value.trim();
  if (!texto) return;

  agregarMensaje(texto, "usuario");
  inputUsuario.value = "";
  setMood("listening");

  var divEscribiendo = agregarMensaje("Mabel está pensando...", "escribiendo");

  // ── AQUÍ TU COMPAÑERO CONECTA EL LLM REAL ──
  // fetch("http://localhost:8000/chat", {
  //   method: "POST",
  //   headers: { "Content-Type": "application/json" },
  //   body: JSON.stringify({ mensaje: texto })
  // })
  // .then(function(res) { return res.json(); })
  // .then(function(data) { recibirRespuestaLLM(data.respuesta, divEscribiendo); });

  // Por ahora simulamos la respuesta:
  simularRespuestaLLM(texto, divEscribiendo);
}

// ─────────────────────────────────────────────────────
// 16. RESPUESTA SIMULADA (reemplazar con LLM real)
// ─────────────────────────────────────────────────────
function simularRespuestaLLM(mensajeUsuario, divEscribiendo) {
  setTimeout(function() {
    var respuesta = "Entiendo cómo te sientes. Estoy aquí para escucharte.";
    if (/(triste|mal|llor|deprim)/i.test(mensajeUsuario)) {
      respuesta = "Lo siento mucho, escucho que estás pasando por un momento difícil. ¿Quieres contarme qué está pasando?";
    } else if (/(feliz|bien|contento|alegr)/i.test(mensajeUsuario)) {
      respuesta = "¡Qué bueno escuchar eso! Me alegra que te sientas bien hoy.";
    } else if (/(ansiedad|ansios|nervios|estres)/i.test(mensajeUsuario)) {
      respuesta = "Entiendo, la ansiedad puede ser muy agotadora. Respira profundo. ¿Qué te está generando eso?";
    }
    recibirRespuestaLLM(respuesta, divEscribiendo);
  }, 1500);
}

// ─────────────────────────────────────────────────────
// 17. PROCESAR RESPUESTA DEL LLM
// ─────────────────────────────────────────────────────
function recibirRespuestaLLM(respuesta, divEscribiendo) {
  if (divEscribiendo && divEscribiendo.parentNode) {
    divEscribiendo.parentNode.removeChild(divEscribiendo);
  }
  agregarMensaje(respuesta, "mabel");
  mabelHablar(respuesta);
}

// ─────────────────────────────────────────────────────
// 18. MICRÓFONO
// ─────────────────────────────────────────────────────
function activarMicrofono() {
  var SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) { alert("Usa Google Chrome para el micrófono."); return; }

  if (micActivo && reconocedor) { reconocedor.stop(); return; }

  reconocedor = new SpeechRecognition();
  reconocedor.lang = "es-CO";
  reconocedor.continuous = false;
  reconocedor.interimResults = false;

  reconocedor.onstart = function() {
    micActivo = true;
    btnMic.classList.add("escuchando");
    btnMic.textContent = "";
    setMood("listening");
  };
  reconocedor.onresult = function(event) {
    inputUsuario.value = event.results[0][0].transcript;
    enviarMensaje();
  };
  reconocedor.onend = function() {
    micActivo = false;
    btnMic.classList.remove("escuchando");
    btnMic.textContent = "";
  };
  reconocedor.onerror = function() {
    micActivo = false;
    btnMic.classList.remove("escuchando");
    btnMic.textContent = "";
    setMood("neutral");
  };
  reconocedor.start();
}

// ─────────────────────────────────────────────────────
// 19. API PÚBLICA PARA EL LLM DE TU COMPAÑERO
// ─────────────────────────────────────────────────────
window.mabelResponder       = function(respuesta) {
  agregarMensaje(respuesta, "mabel");
  mabelHablar(respuesta);
};
window.mabelSetMood         = setMood;
window.mabelDetectarEmocion = detectarEmocion;

// ─────────────────────────────────────────────────────
// 20. INICIO: cargar capas y arrancar
// ─────────────────────────────────────────────────────
//cargarTodasLasCapas();   // Carga todos los SVG inline
//programarParpadeo();     // Inicia el parpadeo automático
//setMood("neutral");      // Estado inicial
cargarTodasLasCapas();

setTimeout(function() {
  programarParpadeo();
}, 1000);

setMood("neutral");