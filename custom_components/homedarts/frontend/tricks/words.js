/*
 * The words of the editor of the darts, which a page gets with it: English, German, Spanish,
 * French and Dutch.
 */

const LANGUAGES_OF_DARTS = ["en", "de", "es", "fr", "nl"];
const WORDS_OF_DARTS = {
  dress_title: ["{name}’s dart", "Der Dart von {name}", "El dardo de {name}", "La fléchette de {name}", "De dart van {name}"],
  dress_lead: [
    "It jumps onto the scoreboard when {name} throws something special.",
    "Er springt auf die Anzeigetafel, wenn {name} etwas Besonderes wirft.",
    "Salta al marcador cuando {name} lanza algo especial.",
    "Elle saute sur le tableau quand {name} lance quelque chose de spécial.",
    "Hij springt op het scorebord als {name} iets bijzonders gooit.",
  ],
  dress_color: ["Color", "Farbe", "Color", "Couleur", "Kleur"],
  dress_face: ["Face", "Gesicht", "Cara", "Visage", "Gezicht"],
  dress_hat: ["Hat", "Hut", "Sombrero", "Chapeau", "Hoed"],
  dress_evening: ["What the evening does to it", "Das macht der Abend mit ihm", "Lo que la velada hace con él", "Ce que la soirée en fait", "Wat de avond met hem doet"],
  dress_hot: ["Hot after three good visits", "Heiß nach drei guten Aufnahmen", "Ardiente tras tres buenas tiradas", "En feu après trois bonnes volées", "Heet na drie goede beurten"],
  dress_plaster: ["Patched up after a bust", "Verpflastert nach einem Bust", "Con tirita tras un bust", "Un pansement après un bust", "Een pleister na een bust"],
  dress_sleepy: ["Tired late at night", "Müde spät am Abend", "Con sueño por la noche", "Fatiguée tard le soir", "Moe laat op de avond"],
  dress_cape: ["With a cape, for good, from the first 180 on", "Mit Umhang, für immer, ab der ersten 180", "Con capa, para siempre, desde el primer 180", "Avec une cape, pour toujours, dès le premier 180", "Met een cape, voor altijd, vanaf de eerste 180"],
  dress_dice: ["Surprise me", "Überrasch mich", "Sorpréndeme", "Surprends-moi", "Verras me"],
  dress_first: ["As in the beginning", "Wie am Anfang", "Como al principio", "Comme au début", "Zoals in het begin"],
  dress_close: ["Close without a change", "Schließen, ohne etwas zu ändern", "Cerrar sin cambios", "Fermer sans rien changer", "Sluiten zonder wijziging"],
  dress_done: ["Done", "Fertig", "Listo", "Terminé", "Klaar"],
  dress_failed: ["That didn’t work. Try again.", "Das hat nicht geklappt. Versuch es noch einmal.", "No ha funcionado. Inténtalo otra vez.", "Cela n’a pas marché. Réessaie.", "Dat lukte niet. Probeer het nog eens."],
  dress_color_0: ["Red", "Rot", "Rojo", "Rouge", "Rood"],
  dress_color_1: ["Orange", "Orange", "Naranja", "Orange", "Oranje"],
  dress_color_2: ["Gold", "Gold", "Dorado", "Or", "Goud"],
  dress_color_3: ["Green", "Grün", "Verde", "Vert", "Groen"],
  dress_color_4: ["Turquoise", "Türkis", "Turquesa", "Turquoise", "Turkoois"],
  dress_color_5: ["Blue", "Blau", "Azul", "Bleu", "Blauw"],
  dress_color_6: ["Purple", "Lila", "Morado", "Violet", "Paars"],
  dress_color_7: ["Pink", "Pink", "Rosa", "Rose", "Roze"],
  dress_happy: ["Happy", "Fröhlich", "Alegre", "Joyeux", "Vrolijk"],
  dress_cool: ["Cool", "Cool", "Con gafas", "Cool", "Cool"],
  dress_cheeky: ["Cheeky", "Frech", "Pícaro", "Espiègle", "Brutaal"],
  dress_starry: ["Starry-eyed", "Sternchen", "Con estrellas", "Des étoiles", "Sterretjes"],
  dress_grumpy: ["Grumpy", "Grummel", "Gruñón", "Grognon", "Knorrig"],
  dress_moustache: ["Moustache", "Schnauzer", "Bigote", "Moustache", "Snor"],
  dress_amazed: ["Amazed", "Staunend", "Asombrado", "Étonné", "Verbaasd"],
  dress_cyclops: ["Cyclops", "Zyklop", "Cíclope", "Cyclope", "Cycloop"],
  dress_none: ["None", "Ohne", "Sin nada", "Sans", "Geen"],
  dress_cap: ["Cap", "Kappe", "Gorra", "Casquette", "Pet"],
  dress_wool: ["Bobble hat", "Bommelmütze", "Gorro con pompón", "Bonnet à pompon", "Muts met pompon"],
  dress_crown: ["Crown", "Krone", "Corona", "Couronne", "Kroon"],
  dress_cowboy: ["Cowboy hat", "Cowboyhut", "Sombrero vaquero", "Chapeau de cowboy", "Cowboyhoed"],
  dress_propeller: ["Propeller hat", "Propellermütze", "Gorra con hélice", "Casquette à hélice", "Propellerpet"],
  dress_chef: ["Chef’s hat", "Kochmütze", "Gorro de cocinero", "Toque", "Koksmuts"],
  dress_viking: ["Viking helmet", "Wikingerhelm", "Casco vikingo", "Casque viking", "Vikinghelm"],
};

export const DART_WORDS = Object.fromEntries(
  LANGUAGES_OF_DARTS.map((lang, index) => [lang, Object.fromEntries(Object.entries(WORDS_OF_DARTS).map(([key, words]) => [key, words[index]]))])
);
