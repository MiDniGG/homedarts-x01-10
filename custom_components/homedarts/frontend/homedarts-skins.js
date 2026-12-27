/*
 * The skins of the scoreboard, made by other people: how they register, what they get and
 * how a card draws them. docs/skins/homedarts-skin.d.ts is what they can count on.
 *
 * A page loads this file only with a card that has a look chosen, or with the editor of one,
 * see looks.js. In Home Assistant it is one file as the cards are (card_bundle.py); so this
 * module names every file of skins/.
 */

import { blanks } from "./skins/html.js";
import "./skins/state.js";
import "./skins/change.js";
import "./skins/settings.js";
import "./skins/helpers.js";
import "./skins/colors.js";
import "./skins/live.js";
import "./skins/picture.js";
import "./skins/moment.js";
import "./skins/pages.js";
import { Registry } from "./skins/registry.js";
import { Look } from "./skins/look.js";
import { addLookFields } from "./skins/fields.js";

// `card` holds what the looks take from the cards.
export function looks(card) {
  const registry = new Registry(undefined, { games: card.KNOWN_GAMES, version: card.cardsVersion() });
  return {
    registry,
    // For the playground, which says where a skin has nothing to show in any game.
    blanks,
    // The look of a card, which may leave its middle empty until then.
    wear: (host, id, until) => new Look(host, id, until, { card, registry }),
    // Puts the looks into the form of an editor.
    addFields: (place) => addLookFields(registry, card, place),
  };
}
