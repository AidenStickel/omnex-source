// 5.11: the five Server page looks (docs/server-page-looks). Same data and actions in each; only the
// organization changes. Picked in Settings → Appearance → Server page; the default is 1. Tabbed Console.
export interface ServerLook { id: number; name: string; blurb: string }

export const SERVER_LOOKS: ServerLook[] = [
  { id: 1, name: "Tabbed Console", blurb: "A tab for each area under the title, so Docker, Tailscale and the rest each get the full width." },
  { id: 2, name: "Section Rail", blurb: "A section list inside the page with Docker's and Tailscale's parts underneath; containers as cards." },
  { id: 3, name: "One Page", blurb: "Everything on one scrolling page of sections that fold open, with jump chips; health is a status bar." },
  { id: 4, name: "Status Wall", blurb: "Twelve live tiles; a tile opens its details in a panel from the right." },
  { id: 5, name: "Service Explorer", blurb: "A live tree of the server, its services, containers and devices on the left; details on the right." },
];

export const DEFAULT_SERVER_LOOK = 1;
