// 10 looks for the 5.10 Code page, environments, the Chat page recents and the Menu button
// (owner request, 2026-12-04, from Claude-app screenshots). Each look is the same working prototype
// (app.js) with its own layout, styling and its own Menu design. Any menu can be tried on any look
// (the toolbar's Menu list, or ?menu=N in the address).
//
// switch: where Chat / Code is chosen. menu: which of the 10 menu designs opens from the Menu button.
// env: how the Code sidebar lists environments. picker: where "Choose environment" sits.
// dialog: how New environment opens.
window.LOOKS = [
  {
    name: "Claude Classic",
    blurb: "Closest to the Claude app: icon row on top, environments as headings with their sessions underneath.",
    where: "Chat / Code icons top right of the sidebar, Menu under them, environment picker above the message box.",
    best: "Feeling at home straight away if you use the Claude app.",
    o: { switch: "icons", menu: 1, env: "groups", picker: "composer", dialog: "modal" },
  },
  {
    name: "Carbon Rail",
    blurb: "Keeps today's thin icon rail on the far left for Chat, Code and Menu; the panel beside it is all environments.",
    where: "Rail on the left with Chat, Code and Menu. Picker in the top bar.",
    best: "Keeping Omnex's current rail while gaining room for recents.",
    o: { switch: "rail", menu: 2, env: "groups", picker: "topbar", dialog: "modal" },
  },
  {
    name: "Tiles",
    blurb: "Chat | Code as one wide switch; each environment is a card with its folder, branch and sessions.",
    where: "Switch at the top of the sidebar. New environment is a three-step wizard.",
    best: "Seeing folders and session counts at a glance.",
    o: { switch: "segmented", menu: 3, env: "cards", picker: "composer", dialog: "wizard" },
  },
  {
    name: "Status Board",
    blurb: "Compact environment rows with a live dot (running, waiting for you, idle) and a session count.",
    where: "Chat and Code as two labelled pills. Picker in the top bar. New environment slides in from the right.",
    best: "Running several agents and spotting which one needs you.",
    o: { switch: "pills", menu: 4, env: "dots", picker: "topbar", dialog: "sheet" },
  },
  {
    name: "Bottom Tabs",
    blurb: "Chat and Code tabs sit at the bottom of the sidebar like a phone app; the top is all recents.",
    where: "Tabs and Menu at the bottom. Environments as a folder tree. The picker is a breadcrumb in the header.",
    best: "Big screens where the top of the sidebar is for recents only.",
    o: { switch: "bottom", menu: 5, env: "tree", picker: "breadcrumb", dialog: "modal" },
  },
  {
    name: "Command",
    blurb: "Built for the keyboard: the Menu is a search box with shortcuts, and the picker searches the same way.",
    where: "Switch at the top. New environment slides in from the right.",
    best: "Keyboard users who know where they want to go.",
    o: { switch: "segmented", menu: 6, env: "groups", picker: "composer", dialog: "sheet" },
  },
  {
    name: "Split Panel",
    blurb: "The sidebar splits in two: environments on top, the chosen environment's sessions below.",
    where: "Chat / Code icons on top. New environment opens as a tall drawer.",
    best: "Environments with many sessions each.",
    o: { switch: "icons", menu: 7, env: "split", picker: "topbar", dialog: "drawer" },
  },
  {
    name: "Dense",
    blurb: "Tight rows, folder paths in small type and keyboard hints everywhere. Fits the most on screen.",
    where: "Pills at the top, breadcrumb picker, compact dialog.",
    best: "Laptops and long lists of environments.",
    o: { switch: "pills", menu: 8, env: "dots", picker: "breadcrumb", dialog: "modal", dense: true },
  },
  {
    name: "Workspace Cards",
    blurb: "The Code home page asks which environment to work in, with big cards; the sidebar keeps cards too.",
    where: "Switch at the top, picker centred on the start screen, wizard for new environments.",
    best: "Starting fresh tasks often in different projects.",
    o: { switch: "segmented", menu: 9, env: "cards", picker: "home", dialog: "wizard" },
  },
  {
    name: "Focus",
    blurb: "A quiet rail and a clean start screen; everything else stays out of the way until you ask for it.",
    where: "Rail with Chat, Code and Menu. Folder tree. Picker centred on the start screen.",
    best: "Long focused sessions with little on screen.",
    o: { switch: "rail", menu: 10, env: "tree", picker: "home", dialog: "modal", quiet: true },
  },
];

// The 10 Menu designs. Every page Omnex has, organized a different way in each.
window.MENUS = [
  { name: "Grouped list", how: "Folds open under the Menu button. Pages sit in six named groups (Work, Create, Automate, Track, Setup, About); each group folds on its own.", best: "A familiar list that stays short: fold the groups you never use." },
  { name: "Three columns", how: "A wide panel beside the rail with three columns. Every page shows a one-line description of what's inside.", best: "Learning where things are; nothing is hidden." },
  { name: "Tile grid", how: "Two columns of tiles under the Menu button, grouped, with live badges (3 new, 38%).", best: "Clicking big targets; spotting counts at a glance." },
  { name: "By status", how: "Sorted by what needs you: Needs you, Running, then everything else in a compact list.", best: "Opening the menu to find what's waiting." },
  { name: "Bottom sheet", how: "Rises from the bottom of the sidebar with a four-column icon grid per group, like a phone.", best: "The Bottom Tabs look and touch screens." },
  { name: "Search first", how: "A Go to… box with recent pages first and a shortcut beside every page. Type to filter.", best: "The keyboard: Menu, type two letters, Enter." },
  { name: "Mega menu", how: "Groups on the left; point at one and its pages appear on the right with every tab inside them (Limits & resets, Spending…).", best: "Jumping straight to a tab deep inside a page." },
  { name: "Compact index", how: "Two tight text columns with no icons and an Alt+number for each page.", best: "Fitting every page in the least space." },
  { name: "Favorites first", how: "Cards with a description; star the pages you use most and they stay on top.", best: "Using a handful of pages every day." },
  { name: "Icon launcher", how: "A quiet grid of icons with small labels and a search box, opening beside the rail.", best: "A clean screen that still reaches every page fast." },
];
