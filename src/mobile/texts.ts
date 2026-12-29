// Hier stehen alle sichtbaren Texte der Handy-Oberflaeche.
//
// So aenderst du einen Text:
//   1. Aendere nur, was zwischen den Anfuehrungszeichen steht.
//   2. Lass den Schluessel (das Wort vor dem Doppelpunkt) und die Anfuehrungszeichen stehen.
//   3. Speichern. Bei "npm run dev" aktualisiert sich die Seite von selbst.
//
// "npm test" prueft die Texte. Nicht erlaubt sind Doppelpunkte, Gedankenstriche und leere Texte.

export const TEXTS = {
  onboarding: {
    // alle Karten, oben rechts
    skip: "skip",
    // Knopf auf Karte 1 und 3
    next: "next",
    // Knopf auf Karte 4
    start: "start",
    // Karte 1
    welcomeTitle: "hey, this is chladni live, an experiment by @stereotib",
    welcomeText: "sound shakes a plate and the plate draws patterns. here you can watch it happen with your own music or microphone input.",
    // Karte 2
    listenTitle: "what should it listen to?",
    listenText: "your microphone or a file from your phone. the sound & data stays on your phone.",
    microphone: "microphone",
    file: "file",
    later: "later",
    // Karte 2 und Blatt "sound", wenn das Mikrofon abgelehnt wird
    micDenied: "no access to the microphone. you can allow it in your browser settings or pick a file instead.",
    // Karte 3
    touchTitle: "touch the plate",
    touchText: "drag your finger to move the spot that shakes it.",
    // Karte 4
    ringTitle: "one ring, three buttons",
    ringText: "tap the ring for sound, tune and more. get rid of it by dragging it to the edge.",
  },
  ring: {
    // Woerter unter den drei Knoepfen am Ring
    sound: "sound",
    tune: "tune",
    more: "more",
    // nur fuer Screenreader (Ring, Ring bei offenem Faecher, Streifen am Rand, Schliessen-Zeichen)
    open: "open the menu",
    close: "close",
    back: "bring the ring back",
  },
  sound: {
    // Blatt "sound"
    title: "sound",
    microphone: "microphone",
    file: "file",
    stop: "stop",
    // Statuszeile
    none: "no sound yet",
    listening: "listening",
    playing: "playing your file",
  },
  tune: {
    // Blatt "tune"
    title: "tune",
    moves: "moves with",
    finger: "my finger",
    music: "the music",
    character: "character",
    texture: "texture",
    figures: "figures",
    look: "look",
    ascii: "ascii",
    drawn: "drawn",
    letters: "letters",
    big: "big",
    medium: "medium",
    small: "small",
    theme: "theme",
    dark: "dark",
    light: "light",
  },
  more: {
    // Blatt "more"
    title: "more",
    record: "record",
    fullscreen: "fullscreen",
    about: "about",
    intro: "see the intro again",
  },
  about: {
    // drei Absaetze unter "about"
    first: "chladni live. sound shakes a virtual plate and the plate draws patterns. made by @stereotib.",
    second: "everything stays in your browser. nothing gets recorded or sent anywhere, no cookies etc. only your settings are stored on your phone.",
    third: "there is more to play with on a laptop in chrome, like catching the sound your computer plays.",
  },
  record: {
    // Blatt "record" im Menue "more"
    inVideo: "in the video",
    withSpot: "with the spot",
    onlyFigure: "only the figure",
    start: "start",
    // am Ring, waehrend aufgenommen wird
    recording: "recording",
    // nach dem Stopp
    ready: "your video is ready",
    save: "save",
    // nur fuer Screenreader
    stop: "stop recording",
  },
  meter: {
    // Messanzeige oben links, nur mit ?debug=1
    fps: "fps",
    average: "avg",
    worst: "worst",
    frame: "frame",
    slow: "over 33 ms",
    compute: "compute",
    // die Stufen der Rechenzeit, in ms
    audio: "audio",
    drive: "drive",
    weights: "weights",
    sum: "mode sum",
    phase: "phase",
    peak: "field max",
    runs: "physics per frame",
    jsTest: "js test",
    wasm: "webassembly",
    yes: "yes",
    no: "no",
    draw: "draw script",
    other: "other script",
    canvas: "canvas",
    css: "css",
    device: "px",
    dpr: "dpr",
    cells: "cells",
    switches: "switches",
    none: "none",
    dirty: "dirty",
    plain: "plain",
    physhz: "physhz",
    modes: "modes",
    smooth: "smooth",
    scriptBound: "script bound",
    gpuBound: "gpu or compositing bound",
  },
  hints: {
    // neben dem Ring, einmalig, wenn noch kein Ton laeuft
    tapRing: "tap the ring to pick a sound",
    // neben dem Ring, wenn der Ton unterbrochen ist
    soundStopped: "the sound stopped. tap to start it again",
    // neben dem Streifen am Rand, einmalig
    ringBack: "tap the edge to bring the ring back",
    // in der Bildmitte, bis das erste Bild da ist
    loading: "loading the plate",
    // ueber der ganzen App, wenn das Handy quer gehalten wird
    rotate: "hold your phone upright. you can lock the rotation in your settings so it stays that way.",
    // oben, wenn eine Datei nicht abgespielt werden kann
    badFile: "this file can't be played. try an mp3, wav or m4a.",
    // Karte 2 und Blatt "sound", wenn das Mikrofon hier gar nicht geht (eingebauter Browser, http)
    micUnusable: "this browser can't use the microphone here. open the page in safari or chrome, or pick a file instead.",
    // Karte 2 und Blatt "sound", wenn es kein Mikrofon gibt
    micMissing: "no microphone found. pick a file instead.",
    // an der Stelle des Bildes, antippbar
    plateFailed: "the plate didn't load. tap to try again.",
    // oben, wenn die Aufnahme scheitert
    recordFailed: "recording didn't work on this device.",
  },
};
