// ═══════════════════════════════════════════════════════
// ANIMACIONES DE MABEL AVATAR
// Solo avatar — sin chat ni respuestas demo.
// Para conectar el LLM real usa window.mabelResponder()
// ═══════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────
// 1. RUTAS DE LAS CAPAS SVG
// ─────────────────────────────────────────────────────
var CAPAS = [
  { id: "capa-bata",     ruta: "capasAvatar/Bata/bata.svg"      },
  { id: "capa-cara",     ruta: "capasAvatar/Cara/cara.svg"       },
  { id: "capa-ojo-izq",  ruta: "capasAvatar/Ojos/ojoIzq.svg"    },
  { id: "capa-ojo-der",  ruta: "capasAvatar/Ojos/ojoDer.svg"     },
  { id: "capa-ceja-der", ruta: "capasAvatar/Cejas/cejaDer.svg"   },
  { id: "capa-ceja-izq", ruta: "capasAvatar/Cejas/cejaIzq.svg"  },
  { id: "capa-pelo",     ruta: "capasAvatar/Pelo/pelo.svg"       },
  { id: "capa-nariz",    ruta: "capasAvatar/Nariz/nariz.svg"     },
  { id: "capa-boca",     ruta: "capasAvatar/Boca/boca.svg"       },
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
};

// ─────────────────────────────────────────────────────
// 3. CARGAR SVG INLINE
// ─────────────────────────────────────────────────────
function cargarSVG(ruta, callback) {
  fetch(ruta)
    .then(function(r) { return r.text(); })
    .then(function(svg) { callback(svg); })
    .catch(function(e) { console.error("Error cargando:", ruta, e); });
}

function cargarTodasLasCapas() {
  for (var i = 0; i < CAPAS.length; i++) {
    (function(capa) {
      cargarSVG(capa.ruta, function(svg) {
        var div = document.getElementById(capa.id);
        if (!div) return;
        div.innerHTML = svg;
        var s = div.querySelector("svg");
        if (s) {
          s.style.width = "100%"; s.style.height = "100%";
          s.style.position = "absolute"; s.style.top = "0"; s.style.left = "0";
        }
      });
    })(CAPAS[i]);
  }
}

function cambiarBoca(nombre) {
  var ruta = BOCA[nombre] || BOCA.neutral;
  cargarSVG(ruta, function(svg) {
    var div = document.getElementById("capa-boca");
    if (!div) return;
    div.innerHTML = svg;
    var s = div.querySelector("svg");
    if (s) {
      s.style.width = "100%"; s.style.height = "100%";
      s.style.position = "absolute"; s.style.top = "0"; s.style.left = "0";
    }
  });
}

// ─────────────────────────────────────────────────────
// 4. EMOCIONES
// ─────────────────────────────────────────────────────
var EMOCIONES = {
  neutral:   { browsY:0,  browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1,    boca:"neutral"  },
  listening: { browsY:-4, browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1.05, boca:"neutral"  },
  happy:     { browsY:-7, browsRotDer:-2, browsRotIzq:2,  eyeScaleY:1.1,  boca:"sonrisa"  },
  sad:       { browsY:6,  browsRotDer:5,  browsRotIzq:-5, eyeScaleY:0.75, boca:"triste"   },
  thinking:  { browsY:-3, browsRotDer:4,  browsRotIzq:0,  eyeScaleY:0.9,  boca:"neutral"  },
  speaking:  { browsY:0,  browsRotDer:0,  browsRotIzq:0,  eyeScaleY:1,    boca:"neutral"  },
};

var emocionActual = "neutral";
var timerParpadeo = null;
var timerLipSync  = null;
var indiceFonema  = 0;

// ─────────────────────────────────────────────────────
// 5. CAMBIAR EMOCIÓN
// ─────────────────────────────────────────────────────
function setMood(emocion) {
  if (!EMOCIONES[emocion]) return;
  emocionActual = emocion;
  var d = EMOCIONES[emocion];

  var cejaDer = document.getElementById("capa-ceja-der");
  var cejaIzq = document.getElementById("capa-ceja-izq");
  var ojoDer  = document.getElementById("capa-ojo-der");
  var ojoIzq  = document.getElementById("capa-ojo-izq");

  var movY = (d.browsY / 1173) * 100;
  if (cejaDer) { cejaDer.style.transform = "translateY("+movY+"%) rotate("+d.browsRotDer+"deg)"; cejaDer.style.transformOrigin = "70% 20%"; }
  if (cejaIzq) { cejaIzq.style.transform = "translateY("+movY+"%) rotate("+d.browsRotIzq+"deg)"; cejaIzq.style.transformOrigin = "30% 20%"; }
  if (ojoDer)  { ojoDer.style.transform  = "scaleY("+d.eyeScaleY+")"; ojoDer.style.transformOrigin = "50% 30%"; }
  if (ojoIzq)  { ojoIzq.style.transform  = "scaleY("+d.eyeScaleY+")"; ojoIzq.style.transformOrigin = "50% 30%"; }

  // Animación de respiración
  var avatar = document.getElementById("avatarScene");
  if (avatar) {
    avatar.classList.remove("avatar-idle","avatar-listening","avatar-thinking","avatar-speaking");
    var clase = { listening:"avatar-listening", thinking:"avatar-thinking", speaking:"avatar-speaking" }[emocion] || "avatar-idle";
    avatar.classList.add(clase);
  }

  if (emocion === "speaking") {
    iniciarLipSync();
  } else {
    detenerLipSync();
    cambiarBoca(d.boca);
  }
}

// ─────────────────────────────────────────────────────
// 6. PARPADEO AUTOMÁTICO
// ─────────────────────────────────────────────────────
function programarParpadeo() {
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
  }, 2500 + Math.random() * 3000);
}

// ─────────────────────────────────────────────────────
// 7. LIP SYNC
// ─────────────────────────────────────────────────────
var VOCALES = ["a","e","i","o","u","neutral","neutral"];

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
// 8. DETECCIÓN DE EMOCIÓN (para usar con el LLM real)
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
// 9. MABEL HABLA (TTS del navegador)
// ─────────────────────────────────────────────────────
function mabelHablar(texto) {
  if (!("speechSynthesis" in window)) return;
  var emocionDetectada = detectarEmocion(texto);
  setMood("speaking");

  var voz = new SpeechSynthesisUtterance(texto);
  voz.lang = "es-CO"; voz.rate = 0.95; voz.pitch = 1.08;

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
// 10. API PÚBLICA — tu compañero conecta el LLM aquí
// ─────────────────────────────────────────────────────

// Llama esto con la respuesta del LLM para que Mabel hable y anime:
// window.mabelResponder("Hola, estoy aquí para escucharte.")
window.mabelResponder = function(respuesta) {
  mabelHablar(respuesta);
};

// Cambia el estado manualmente:
// window.mabelSetMood("listening") | "thinking" | "speaking" | "happy" | "sad" | "neutral"
window.mabelSetMood = setMood;

// Detecta la emoción de un texto:
// window.mabelDetectarEmocion("me siento triste") → "sad"
window.mabelDetectarEmocion = detectarEmocion;

// ─────────────────────────────────────────────────────
// 11. INICIO
// ─────────────────────────────────────────────────────
cargarTodasLasCapas();
setTimeout(function() { programarParpadeo(); }, 1000);
setMood("neutral");