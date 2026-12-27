/*
 * The titles of the tricks, each language with a joke of its own: what makes people smile in
 * one is no translation of the other. Kind, short, and clear to a grandmother and to a child.
 * A title is one line on a ribbon, so it has 24 letters at most.
 */

// English, German, Spanish, French and Dutch.
const LANGUAGES_OF_TITLES = ["en", "de", "es", "fr", "nl"];
const WORDS_OF_TRICKS = {
  three_doubles: ["Flying doubles!", "Doppeldecker!", "¡Dobles al vuelo!", "Haute voltige !", "Dubbeldekker!"],
  two_doubles: ["Tandem time!", "Doppelt hält besser!", "¡Vamos en tándem!", "En tandem !", "Op de tandem!"],
  three_triples: ["Triple alarm!", "Triple-Alarm!", "¡Alarma triple!", "Alerte aux triples !", "Tripelalarm!"],
  three_twenties: ["The Roaring Twenties!", "Die wilden Zwanziger!", "¡Los locos años veinte!", "Les Années folles !", "De wilde jaren twintig!"],
  three_of_a_kind: ["It’s triplets!", "Es sind Drillinge!", "¡Son trillizos!", "Ce sont des triplés !", "Het is een drieling!"],
  same_bed: ["Knock, knock, knock!", "Klopf, klopf, klopf!", "¡Toc, toc, toc!", "Toc, toc, toc !", "Klop, klop, klop!"],
  shanghai_hand: ["Shanghai dragon!", "Shanghai-Drache!", "¡Dragón de Shanghái!", "Dragon de Shanghai !", "Shanghaidraak!"],
  tight_group: ["Group hug!", "Gruppenkuscheln!", "¡Abrazo en grupo!", "Câlin collectif !", "Groepsknuffel!"],
  neighbours: ["Lovely neighbours!", "Gute Nachbarn!", "¡Qué buenos vecinos!", "Fête des voisins !", "Gezellige buren!"],
  world_tour: ["Globetrotters!", "Einmal um die Welt!", "¡La vuelta al mundo!", "Le tour du monde !", "Rondje om de wereld!"],
  straight: ["What a straight!", "Straße frei!", "¡Todo recto!", "Belle suite, en route !", "Wat een straatje!"],
  both_bulls: ["Twice the bull!", "Der Stier ist los!", "¡Menudo toro!", "Quel taureau !", "De stier is los!"],
  all_red: ["Hot, hot, hot!", "Dreimal scharf!", "¡Cómo pica!", "Chaud devant !", "Heet, heter, heetst!"],
  all_green: ["Green all the way!", "Grüne Welle!", "¡Todo en verde!", "Que des feux verts !", "Groene golf!"],
  checkerboard: ["A splash of colour!", "Kunterbunt!", "¡Viva el color!", "Haut en couleur !", "Bonte boel!"],
  sandwich: ["Dart sandwich!", "Einmal Dart-Sandwich!", "¡Marchando un bocata!", "Un sandwich, un !", "Broodje dart!"],
  upstairs: ["Onwards and upwards!", "Es geht aufwärts!", "¡Hacia arriba!", "Ça monte, ça monte !", "Trapje op!"],
  slide: ["Wheeee!", "Rutschpartie!", "¡Al tobogán!", "Et ça glisse !", "Roetsj!"],
  rescue: ["Dart to the rescue!", "Super-Dart hilft!", "¡Al rescate!", "Superfléchette !", "Superpijl to the rescue!"],
  repdigit: ["Cheers to that!", "Schnapszahl! Prost!", "¡Chinchín!", "Tchin-tchin !", "Proost!"],
  ton: ["Right on the money!", "Genau hundert!", "¡Cien, ni más ni menos!", "Cent tout rond !", "Precies honderd!"],
  echo: ["Echo … echo … echo", "Echo … Echo … Echo", "Eco … eco … eco", "Écho … écho … écho", "Echo … echo … echo"],
  copycat: ["Copycat!", "Nachgemacht!", "¡Copión!", "Copie-chat !", "Kopieerkat!"],
  counter: ["Right back at you!", "Und Konter!", "¡Contraataque!", "Et la riposte !", "Pats! Terug!"],
  landing: ["Perfect landing!", "Punktlandung!", "¡Qué aterrizaje!", "Bel atterrissage !", "Zachte landing!"],
  premiere: ["Curtain up!", "Vorhang auf!", "¡Arriba el telón!", "Grande première !", "Première!"],
  best_so_far: ["Flying high!", "Höhenflug!", "¡Por las nubes!", "Au septième ciel !", "Hoogvlieger!"],
  steady: ["Like clockwork!", "Wie ein Uhrwerk!", "¡Como un reloj!", "Une vraie horloge !", "Het loopt als een klok!"],
  phoenix: ["Up from the ashes!", "Phönix ist zurück!", "¡Como el ave fénix!", "Tel un phénix !", "Uit de as herrezen!"],
  overtake: ["Beep beep! Overtaking!", "Auf der Überholspur!", "¡Adelantando!", "Attention, je double !", "Even inhalen!"],
  comeback: ["Turbo tortoise!", "Turbo-Schildkröte!", "¡Tortuga turbo!", "Tortue turbo !", "Turboschildpad!"],
  long_night: ["Still burning bright!", "Dauerbrenner!", "¡Qué aguante!", "Toujours la flamme !", "Lange adem!"],
  cheer_up: ["Chin up!", "Kopf hoch!", "¡Arriba ese ánimo!", "Allez, courage !", "Kop op!"],
  three_misses: ["A breath of fresh air!", "Luftnummer!", "¿Dónde está la diana?", "Courant d’air !", "Frisse lucht!"],
  breakfast: ["Breakfast is ready!", "Frühstück ist fertig!", "¡A desayunar!", "Le petit déj’ est prêt !", "Ontbijt staat klaar!"],
  lonely_one: ["Slow and steady!", "Einsame Spitze!", "¡Sin prisas!", "Rien ne sert de courir…", "Haastige spoed …"],
  wrong_door: ["Left with a neighbour!", "Beim Nachbarn abgegeben!", "¡Entregado al vecino!", "Livré chez le voisin !", "Bij de buren bezorgd!"],
  crash: ["Pfffffft …", "Die Luft ist raus!", "¡Se desinfla!", "Pschitt !", "Leeg, pfff …"],
  first_dart_bust: ["Hello, goodbye!", "Kurzbesuch!", "¡Hola y adiós!", "Coucou, au revoir !", "Hallo en doei!"],
  serial_bust: ["Overflowing again!", "Land unter!", "¡Se desborda!", "Ça déborde !", "Het bad loopt over!"],
  on_one: ["Last stop: number one!", "Endstation: 1", "Fin de trayecto: el 1", "Terminus : le 1 !", "Eindhalte: 1"],
  double_trouble: ["Tiptoed away!", "Auf Zehenspitzen weg!", "¡Se fue de puntillas!", "Parti en douce !", "Op kousenvoeten weg!"],
  wire: ["By a whisker!", "Um Haaresbreite!", "¡Por un pelo!", "À un cheveu près !", "Op een haartje na!"],
  bogey: ["Wrong room!", "Falsches Zimmer!", "¡Esta no es la puerta!", "Mauvaise chambre !", "Verkeerde kamer!"],
  white_horse: ["White horse!", "Weißes Ross!", "¡Caballo blanco!", "Au galop, cheval blanc !", "Wit paard!"],
  closed_shop: ["Sorry, we’re closed!", "Heute Ruhetag!", "¡Cerrado por siesta!", "Fermeture annuelle !", "Even gesloten!"],
  hole_in_one: ["Hole in one!", "Ein Ass!", "¡Hoyo en uno!", "Trou en un !", "Hole-in-one!"],
  bunker: ["Off to the beach!", "Ab in den Sandkasten!", "¡A la playa!", "Vive la plage !", "Lekker naar het strand!"],
  home_run: ["Out of the park!", "Raus aus dem Stadion!", "¡Fuera del estadio!", "Hors du stade !", "Het stadion uit!"],
  diet: ["Half a pizza left!", "Nur noch halbe Pizza!", "¡Queda media pizza!", "Reste une demi-pizza !", "Nog een halve pizza!"],
  revenge: ["Revenge is sweet!", "Rache ist süß!", "¡Dulce venganza!", "Douce revanche !", "Wraak is zoet!"],
  own_goal: ["Own goal, oops!", "Eigentor!", "¡Gol en propia puerta!", "But contre son camp !", "Eigen doelpunt!"],
  nine_lives: ["Nine lives!", "Sieben Leben!", "¡Siete vidas!", "Neuf vies !", "Negen levens!"],
  back_to_start: ["Back to square one!", "Zurück auf Anfang!", "¡Vuelta a empezar!", "Retour au départ !", "Terug naar af!"],
  seven_leagues: ["Seven-league boots!", "Siebenmeilenstiefel!", "¡Botas de siete leguas!", "Bottes de sept lieues !", "Zevenmijlslaarzen!"],
  pi: ["Easy as pi!", "Mathe-Genie!", "¡Genio de las mates!", "Un génie des maths !", "Wiskundewonder!"],
  answer: ["The answer to it all!", "Die Antwort auf alles!", "¡La respuesta a todo!", "La réponse à tout !", "Het antwoord op alles!"],
  jackpot: ["Jackpot!", "Jackpot!", "¡Premio gordo!", "Jackpot !", "Jackpot!"],
  thirteen: ["Lucky thirteen, meow!", "Miau! Die Dreizehn!", "¡Trece, miau!", "Treize, miaou !", "Dertien, miauw!"],
  advent: ["Door number 24!", "Türchen 24!", "¡Casilla 24!", "La case numéro 24 !", "Vakje 24!"],
  night_owl: ["Night owls!", "Nachteulen!", "¡Aves nocturnas!", "Oiseaux de nuit !", "Nachtuilen!"],
  // The second and the third one of an evening, for the gags that grow.
  breakfast_2: ["Second breakfast!", "Zweites Frühstück!", "¡Segundo desayuno!", "Deuxième petit déj’ !", "Tweede ontbijt!"],
  breakfast_3: ["Breakfast buffet!", "Frühstücksbuffet!", "¡Bufé de desayuno!", "Buffet du matin !", "Ontbijtbuffet!"],
  three_misses_2: ["Even more fresh air!", "Noch mehr Frischluft!", "¡Cuánto aire fresco!", "Ça souffle encore !", "Nog meer frisse lucht!"],
  three_misses_3: ["It’s getting windy!", "Hier zieht’s gewaltig!", "¡Menudo vendaval!", "Quelle tempête !", "Het stormt hier!"],
  sandwich_2: ["Double dart sandwich!", "Doppelt belegt, bitte!", "¡Bocata doble!", "Un double sandwich !", "Dubbel belegd, graag!"],
  sandwich_3: ["The sandwich tower!", "Der Sandwich-Turm!", "¡La torre de bocatas!", "La tour de sandwichs !", "De broodjestoren!"],
  // A trick that this card doesn't know yet.
  surprise: ["Surprise!", "Überraschung!", "¡Sorpresa!", "Surprise !", "Verrassing!"],
};

// The titles as texts of the cards, trick_three_doubles and so on, by language.
export const TITLES = Object.fromEntries(
  LANGUAGES_OF_TITLES.map((lang, index) => [
    lang,
    Object.fromEntries(Object.entries(WORDS_OF_TRICKS).map(([name, words]) => [`trick_${name}`, words[index]])),
  ])
);
