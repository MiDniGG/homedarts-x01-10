// Brings the cards of an update to the pages that are open.

// A page that stays open, such as that of a tablet on the wall, keeps the cards it loaded
// when an update restarts Home Assistant. Once the page is connected again, it looks for
// the address of the cards in the dashboard resources a few times, as the boards set up a
// while later, and loads again when it is another, once for each.
const LOOKS = [10_000, 30_000, 90_000];
const RELOADED = "homedarts-reloaded";

export async function followUpdate(connection, reload, own = import.meta.url) {
  const folder = (path) => path.split("/")[2];
  const resources = await connection.sendMessagePromise({ type: "lovelace/resources" }).catch(() => []);
  const current = resources
    .map(({ url }) => String(url).split("?")[0])
    .find((url) => /^\/homedarts\/[^/]+\/homedarts-strategy\.js$/.test(url));
  if (!current || folder(current) === folder(new URL(own).pathname) || window.sessionStorage.getItem(RELOADED) === current) return;
  window.sessionStorage.setItem(RELOADED, current);
  reload();
}

export async function watchUpdates(page = window) {
  const connected = await Promise.resolve(page.hassConnection).catch(() => null);
  connected?.conn.addEventListener("ready", () => {
    for (const wait of LOOKS) setTimeout(() => followUpdate(connected.conn, () => page.location.reload()), wait);
  });
}
