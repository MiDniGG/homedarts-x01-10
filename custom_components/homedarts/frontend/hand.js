/*
 * A hand on a card. What is drawn anew between the press and the release of a tap never hears of
 * the tap, a slider lets go of the finger, and a field forgets where somebody types in it. So
 * whoever draws what came by itself asks here first, and draws it once the hand is gone. What the
 * hand does itself, as the click at the end of a tap, is drawn at once.
 */

// Nobody hears of every end of a press: so long after its last sign it is over.
const PRESS_ENDS = 5000;
// On a touch screen, the click comes a moment after the finger has left.
const CLICK_COMES = 60;
// The browser shows a list or a palette of its own over these.
const OPENS_LIST = "select, input[type=color]";
const TYPED_IN = "input:not([type=checkbox], [type=radio], [type=range]), textarea";

const inUse = (field) => field.getRootNode().activeElement === field;

export class Hand {
  // What is pressed, and whether the finger is still on it.
  pressed = null;
  down = false;
  // The field that somebody types in or whose list is open.
  field = null;
  late = new Set();

  // Hears what happens in a shadow root. That of a card doesn't hear of a change in a root inside
  // of it, so each root with fields is told of.
  watch(root) {
    const hear = (type, heard) => root.addEventListener(type, (event) => heard(event.composedPath()[0], event), true);
    const leaves = (field) => field === this.field && setTimeout(() => this.leaves(field));
    hear("pointerdown", (target, { button }) => !button && this.begins(target));
    hear("input", (field) => this.moves(field));
    // A time counts with each of its parts, and whoever typed the hours goes on with the minutes.
    hear("change", (field) => field.type !== "time" && leaves(field));
    hear("focusout", leaves);
    // The focus can also go from one field to the next in a root that nobody told of.
    hear("keydown", () => this.field && setTimeout(() => this.looks()));
    hear("click", () => this.goes());
  }

  // What is gone all the same, no tap finds any more.
  get presses() {
    return Boolean(this.pressed?.isConnected);
  }

  get busy() {
    return this.presses || Boolean(this.field?.isConnected);
  }

  // Whether what came has to wait. Then `draw` is called once the hand is gone.
  waits(draw) {
    if (this.busy) this.late.add(draw);
    return this.busy;
  }

  begins(target) {
    if (target.matches(OPENS_LIST)) this.field = target;
    else {
      this.pressed = target;
      this.down = true;
      this.lasts(PRESS_ENDS);
    }
    for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, this.lifts, true);
  }

  lifts = () => {
    for (const type of ["pointerup", "pointercancel"]) window.removeEventListener(type, this.lifts, true);
    this.down = false;
    if (this.pressed) this.lasts(CLICK_COMES);
    // A finger that began to scroll on a list has not opened it.
    if (this.field) setTimeout(() => this.looks(), CLICK_COMES);
  };

  lasts(time) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.pressed = null;
      this.draws();
    }, time);
  }

  moves(field) {
    if (this.down) this.lasts(PRESS_ENDS);
    if (field.matches(TYPED_IN)) this.field = field;
  }

  // What was typed or chosen counts. By now the focus is where the same key or tap took it.
  leaves(field) {
    if (this.field === field) this.field = null;
    this.draws();
  }

  looks() {
    if (this.field && !inUse(this.field)) this.leaves(this.field);
  }

  // The tap has found what it was for: what it does itself is drawn first, and then what waited.
  // Or the card has left the page.
  goes() {
    clearTimeout(this.timer);
    this.pressed = null;
    this.down = false;
    if (this.field && !inUse(this.field)) this.field = null;
    if (this.late.size) setTimeout(() => this.draws());
  }

  // Somebody goes elsewhere with a key: what a field has counts, and nothing waits any more.
  ends() {
    this.field?.blur();
    this.goes();
  }

  draws() {
    if (this.busy) return;
    const late = [...this.late];
    this.late.clear();
    for (const draw of late) draw();
  }
}
