"use strict";

const { nodes, edges } = window.graphData;
const kinds = {
  friendship: { name: "Дружба", singular: "Дружба", color: "var(--accent)" },
  conflict: { name: "Конфликты", singular: "Конфликт", color: "#EF625F" },
  romantic: { name: "Романтические отношения", singular: "Романтические отношения", color: "var(--romantic)" },
  ex_romantic: { name: "Бывшие отношения", singular: "Бывшие отношения", color: "#7696EF" }
};
const $ = id => document.getElementById(id);
const themeToggle = $("theme-toggle");
function applyTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#353633" : "#F6F1E6";
  themeToggle.setAttribute("aria-pressed", String(dark));
  themeToggle.querySelector(".theme-tooltip").textContent = dark ? "Светлая тема" : "Тёмная тема";
}
applyTheme(document.documentElement.dataset.theme === "dark");
themeToggle.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  applyTheme(dark);
  try {
    localStorage.setItem("ru-media-theme", dark ? "dark" : "light");
  } catch {}
});

const network = $("network");
const world = $("world");
const inspector = $("inspector");
const details = $("details");
const search = $("search");
const suggestions = $("suggestions");
const views = $("views");
const filters = $("filters");
let focusedKind = null;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const mobile = matchMedia("(max-width: 720px)");
// Rotate the entire layout rigidly after converting Gephi's upward Y axis.
const mapAngle = 40 * Math.PI / 180;
const mapCosine = Math.cos(mapAngle);
const mapSine = Math.sin(mapAngle);
const people = new Map(nodes.map(node => [node.id, {
  ...node,
  x: node.x * mapCosine + node.y * mapSine,
  y: node.x * mapSine - node.y * mapCosine,
  related: []
}]));
const relations = new Map(edges.map(edge => [edge.id, edge]));
const pairKey = edge => [edge.source, edge.target].sort().join(":");
const pairEdges = new Map();
for (const edge of edges) {
  people.get(edge.source).related.push(edge);
  if (edge.target !== edge.source) people.get(edge.target).related.push(edge);
  const key = pairKey(edge);
  if (!pairEdges.has(key)) pairEdges.set(key, []);
  pairEdges.get(key).push(edge);
}
// Each additional link increases the portrait diameter by the same percentage.
for (const person of people.values()) {
  person.size = 8.5 * 1.075 ** Math.max(0, person.related.length - 1);
}
const other = (edge, id) => people.get(edge.source === id ? edge.target : edge.source);

function element(tag, className = "", content = "") {
  const item = document.createElement(tag);
  item.className = className;
  item.textContent = content;
  return item;
}

function svg(tag, attributes = {}) {
  const item = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) item.setAttribute(name, value);
  return item;
}

function initials(label) {
  return label.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
}

function portrait(person, className = "") {
  const fallback = () => element("span", `avatar ${className}`, initials(person.label));
  if (!person.photo) return fallback();
  const img = element("img", `avatar ${className}`);
  img.alt = "";
  img.src = person.photo;
  img.addEventListener("error", () => img.replaceWith(fallback()), { once: true });
  return img;
}

function buildComponents() {
  const pending = new Set(people.keys());
  const components = [];
  while (pending.size) {
    const first = pending.values().next().value;
    const queue = [people.get(first)];
    pending.delete(first);
    for (const person of queue) {
      for (const edge of person.related) {
        const neighbor = other(edge, person.id);
        if (pending.delete(neighbor.id)) queue.push(neighbor);
      }
    }
    components.push(queue);
  }
  return components.sort((a, b) => b.length - a.length);
}
const components = buildComponents();
const componentBounds = new Map([["all", bounds([...people.values()])]]);
components.forEach((group, index) => {
  const code = String(index);
  const examples = [...group].sort((a, b) => b.related.length - a.related.length);
  group.forEach(person => { person.component = code; });
  componentBounds.set(code, bounds(group));
  if (index === 0) {
    views.add(new Option("Основная сеть", code));
    views.add(new Option("Вся карта", "all"));
  } else {
    views.add(new Option(group.length === 2 ? examples.map(person => person.label).join(" и ") : `Группа «${examples[0].label}»`, code));
  }
});
function bounds(group) {
  return {
    left: Math.min(...group.map(n => n.x - n.size)),
    right: Math.max(...group.map(n => n.x + n.size)),
    top: Math.min(...group.map(n => n.y - n.size)),
    bottom: Math.max(...group.map(n => n.y + n.size))
  };
}

function curve(edge) {
  const [first, second] = [people.get(edge.source), people.get(edge.target)].sort((a, b) => a.id.localeCompare(b.id));
  if (Number.isInteger(edge.outer_route)) {
    const [left, right] = [first, second].sort((a, b) => a.x - b.x);
    const span = right.x - left.x;
    const crest = -320 - edge.outer_route * 17;
    return `M ${left.x} ${left.y} C ${left.x + span * .17} ${crest}, ${right.x - span * .17} ${crest}, ${right.x} ${right.y}`;
  }
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const length = Math.hypot(dx, dy);
  if (!length) {
    const r = first.size * 3;
    return `M ${first.x} ${first.y} c ${r} ${-r}, ${r} ${r}, 0 0`;
  }
  const peers = pairEdges.get(pairKey(edge));
  const direction = peers.length > 1 ? (peers.indexOf(edge) - (peers.length - 1) / 2) * 2 : 1;
  const bend = Math.max(12, Math.min(115, length * .35)) * direction;
  const x = (first.x + second.x) / 2 - dy / length * bend;
  const y = (first.y + second.y) / 2 + dx / length * bend;
  return `M ${first.x} ${first.y} Q ${x} ${y} ${second.x} ${second.y}`;
}

for (const edge of edges) {
  const group = svg("g", { class: Number.isInteger(edge.outer_route) ? "edge outer-edge" : "edge", "data-kind": edge.kind });
  group.style.setProperty("--tone", kinds[edge.kind].color);
  const d = curve(edge);
  const line = svg("path", { class: "edge-line", d });
  const hit = svg("path", {
    class: "edge-hit", d, "data-edge": edge.id, tabindex: "0", role: "button",
    "aria-label": `${edge.display_label || kinds[edge.kind].singular}: ${people.get(edge.source).label} и ${people.get(edge.target).label}`
  });
  group.append(line, hit);
  $("edges").append(group);
  edge.element = group;
  edge.hit = hit;
  if (Number.isInteger(edge.outer_route)) {
    const box = line.getBBox();
    const component = componentBounds.get(people.get(edge.source).component);
    for (const extent of [component, componentBounds.get("all")]) {
      extent.top = Math.min(extent.top, box.y - 5);
      extent.bottom = Math.max(extent.bottom, box.y + box.height + 5);
    }
  }
}

for (const person of people.values()) {
  const { id, x, y, size } = person;
  const group = svg("g", {
    class: "node", transform: `translate(${x},${y})`, "data-person": id,
    tabindex: "0", role: "button", "aria-label": person.label
  });
  const mask = svg("clipPath", { id: `portrait-${id}` });
  mask.append(svg("circle", { r: size }));
  $("masks").append(mask);
  const background = svg("circle", { r: size, fill: "#55574f" });
  if (person.related.length <= 2) {
    background.setAttribute("stroke", "transparent");
    background.setAttribute("stroke-width", "6");
    background.setAttribute("vector-effect", "non-scaling-stroke");
  }
  group.append(background);
  const fallback = svg("text", { "text-anchor": "middle", y: size * .29, fill: "#f5f4f0", "font-size": size * .82 });
  fallback.textContent = initials(person.label);
  group.append(fallback);
  if (person.photo) {
    const image = svg("image", {
      href: person.photo, x: -size, y: -size, width: 2 * size, height: 2 * size,
      "clip-path": `url(#portrait-${id})`, preserveAspectRatio: "xMidYMid slice"
    });
    image.addEventListener("error", () => image.remove(), { once: true });
    group.append(image);
  }
  group.append(svg("circle", { r: size + 1.8, class: "node-ring" }));
  $("nodes").append(group);
  person.element = group;
}

let selection = null;
let highlighted = new Set();
let revealNames = false;
let view = { x: 0, y: 0, k: 1 };

let animation = 0;
let width = 0;
let height = 0;
let activatedBy = null;
const canvas = document.createElement("canvas").getContext("2d");
const clamp = (n, low, high) => Math.max(low, Math.min(n, high));

function bottomClearance() {
  return mobile.matches ? 61 : width >= 1100 ? 14 : 54;
}

function area() {
  const pad = mobile.matches ? 12 : 32;
  return { left: pad, top: mobile.matches ? 13 : width >= 1100 ? 4 : 11, right: width - pad, bottom: height - bottomClearance() };
}
function fit(region) {
  const box = area();
  const max = views.value !== "all" && views.value !== "0" ? 2 : 1.75;
  const k = Math.min(max, (box.right - box.left) / (region.right - region.left), (box.bottom - box.top) / (region.bottom - region.top));
  return { x: (box.left + box.right - (region.left + region.right) * k) / 2, y: (box.top + box.bottom - (region.top + region.bottom) * k) / 2, k };
}

function draw(next) {
  view = next;
  world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.k})`);
  for (const person of people.values()) {
    const x = person.x * view.k + view.x;
    const y = person.y * view.k + view.y;
    const radius = person.size * view.k;
    const onScreen = x + radius > 0 && x - radius < width && y + radius > 0 && y - radius < height - bottomClearance();
    person.element.setAttribute("tabindex", onScreen ? "0" : "-1");
  }
  for (const edge of edges) {
    const visible = [edge.source, edge.target].some(id => people.get(id).element.getAttribute("tabindex") === "0");
    edge.hit.setAttribute("tabindex", visible ? "0" : "-1");
  }
  drawLabels();
}

function setView(next, smooth = true) {
  cancelAnimationFrame(animation);
  if (!smooth || reducedMotion.matches) return draw(next);
  const from = view;
  const start = performance.now();
  function frame(now) {
    const t = 1 - (1 - Math.min(1, (now - start) / 290)) ** 3;
    draw(t === 1 ? next : { x: from.x + (next.x - from.x) * t, y: from.y + (next.y - from.y) * t, k: from.k + (next.k - from.k) * t });
    if (t < 1) animation = requestAnimationFrame(frame);
  }
  animation = requestAnimationFrame(frame);
}

function linesFor(name, maxWidth) {
  if (canvas.measureText(name).width <= maxWidth || !name.includes(" ")) return [name];
  const words = name.split(/\s+/);
  const options = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(" "), words.slice(i + 1).join(" ")]);
  return options.sort((a, b) => Math.max(...a.map(s => canvas.measureText(s).width)) - Math.max(...b.map(s => canvas.measureText(s).width)))[0];
}
function overlaps(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}
function drawLabels() {
  const layer = $("labels");
  const fragment = document.createDocumentFragment();
  const screen = [...people.values()].filter(person => person.element.getAttribute("tabindex") === "0")
    .map(person => ({
      person, x: person.x * view.k + view.x, y: person.y * view.k + view.y, r: person.size * view.k
    }));
  const important = item => highlighted.has(item.person.id);
  const primary = item => selection?.type === "person" && item.person.id === selection.id;
  screen.sort((a, b) => Number(primary(b)) - Number(primary(a)) || Number(important(b)) - Number(important(a)) || b.person.related.length - a.person.related.length);
  const maxLabels = revealNames ? screen.length : view.k > 1.65 ? 48 : view.k > .65 ? (mobile.matches ? 9 : 16) : view.k > .29 ? 6 : 0;
  const font = revealNames ? 10 : view.k > 1.25 ? 12 : 11;
  canvas.font = `500 ${font}px ${getComputedStyle(network).fontFamily}`;
  const occupied = screen.map(({ x, y, r }) => ({ left: x - r - 2, right: x + r + 2, top: y - r - 2, bottom: y + r + 2 }));
  const mapBox = network.getBoundingClientRect();
  const overlays = [document.querySelector(".map-controls"), document.querySelector(".map-hint"), inspector];
  for (const overlay of overlays) {
    const box = overlay.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    occupied.push({ left: box.left - mapBox.left, right: box.right - mapBox.left, top: box.top - mapBox.top, bottom: box.bottom - mapBox.top });
  }
  let shown = 0;
  for (const point of screen) {
    const { person, x, y, r } = point;
    if (!important(point) && (shown >= maxLabels || (selection && !revealNames))) continue;
    const lines = linesFor(person.label, revealNames ? 96 : 105);
    const textWidth = Math.max(...lines.map(line => canvas.measureText(line).width));
    const steps = revealNames ? [[0, 0], [-9, 0], [9, 0], [0, 12], [-18, 12], [18, 12], [0, 24]] : [[0, 0], [-6, 0], [6, 0], [0, 8]];
    for (const [dx, dy] of steps) {
      const cy = y + r + 4 + dy;
      const rect = { left: x + dx - textWidth / 2 - 3, right: x + dx + textWidth / 2 + 3, top: cy, bottom: cy + lines.length * (font + 1) + 1 };
      if (rect.left < 4 || rect.right > width - 4 || rect.bottom > height - bottomClearance() + 3 || occupied.some(box => overlaps(box, rect))) continue;
      const label = svg("text", { class: `map-label${selection && !important(point) ? " is-dim" : ""}`, "font-size": font, x: x + dx, y: cy + font });
      lines.forEach((line, index) => {
        const span = svg("tspan", { x: x + dx, dy: index ? font + 1 : 0 });
        span.textContent = line;
        label.append(span);
      });
      fragment.append(label);
      occupied.push(rect);
      shown++;
      break;
    }
  }
  layer.replaceChildren(fragment);
}

function refreshSelection() {
  highlighted = new Set();
  const focusEdges = new Set();
  if (selection?.type === "person") {
    const person = people.get(selection.id);
    highlighted.add(person.id);
    for (const edge of person.related) {
      highlighted.add(other(edge, person.id).id);
      focusEdges.add(edge.id);
    }
  } else if (selection?.type === "edge") {
    const edge = relations.get(selection.id);
    highlighted.add(edge.source);
    highlighted.add(edge.target);
    focusEdges.add(edge.id);
  }
  for (const person of people.values()) {
    person.element.classList.toggle("is-dim", Boolean(selection && !highlighted.has(person.id)));
    person.element.classList.toggle("is-selected", highlighted.has(person.id) && (selection.type === "edge" || selection.id === person.id));
  }
  for (const edge of edges) {
    edge.element.classList.toggle("is-filtered", Boolean(focusedKind && edge.kind !== focusedKind));
    edge.element.classList.toggle("is-dim", Boolean(selection && !focusEdges.has(edge.id)));
    edge.element.classList.toggle("is-focused", focusEdges.has(edge.id));
  }
  draw(view);
}

function showDetails(type, id, trigger) {
  if (inspector.hidden) activatedBy = trigger || document.activeElement;
  selection = { type, id };
  details.replaceChildren();
  inspector.hidden = false;
  inspector.scrollTop = 0;
  if (type === "person") renderPerson(people.get(id));
  else renderEdge(relations.get(id));
  refreshSelection();
}

function closeDetails(restoreFocus = false) {
  if (!selection) return;
  selection = null;
  inspector.hidden = true;
  details.replaceChildren();
  refreshSelection();
  if (restoreFocus && activatedBy instanceof Element && activatedBy.getAttribute("tabindex") !== "-1") {
    activatedBy.focus({ preventScroll: true });
  }
  activatedBy = null;
}

function plural(count, words) {
  const end = count % 10;
  return words[count % 100 >= 11 && count % 100 <= 14 ? 2 : end === 1 ? 0 : end >= 2 && end <= 4 ? 1 : 2];
}

function panelHeading(text) {
  const title = element("h2", "", text);
  title.id = "detail-title";
  inspector.setAttribute("aria-labelledby", title.id);
  return title;
}

function relationshipPeriod(attributes) {
  const { start_date: start, end_date: end } = attributes;
  if (start && end) return `Период: ${start} — ${end}`;
  if (start) return `Начало: ${start}`;
  if (end) return `Окончание: ${end}`;
  return "";
}

function renderPerson(person) {
  const { description, category, real_name: realName } = person.attributes;
  const count = person.related.length;
  details.append(portrait(person, "profile-photo"), panelHeading(person.label));
  if (realName && normalize(realName) !== normalize(person.label)) details.append(element("p", "meta", realName));
  if (description) details.append(element("p", "", description));
  if (category) details.append(element("p", "meta", category));
  details.append(element("p", "meta", `${count} ${plural(count, ["связь", "связи", "связей"])} на карте`));
  if (person.social) {
    const { url, platform, label } = person.social;
    const row = element("p", "meta");
    const link = element("a", "social-link", label);
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    if (!label.includes(platform)) row.append(document.createTextNode(platform + " "));
    row.append(link);
    details.append(row);
  }
  if (person.memberships?.length) {
    details.append(element("h3", "profile-section-title", "Объединения и проекты"));
    const membership = element("div", "memberships");
    for (const entry of person.memberships) {
      const row = element("p", "membership-row");
      const name = entry.source_url?.startsWith("https://") || entry.source_url?.startsWith("http://")
        ? element("a", "membership-link", entry.group)
        : element("strong", "", entry.group);
      if (name instanceof HTMLAnchorElement) {
        name.href = entry.source_url;
        name.target = "_blank";
        name.rel = "noopener noreferrer";
      }
      const role = entry.status === "Тематическая группа" ? entry.role : entry.status;
      row.append(name, document.createTextNode(role ? " — " + role.toLowerCase() : ""));
      membership.append(row);
    }
    details.append(membership);
  }
  if (person.related.length) details.append(element("h3", "profile-section-title", "История связей"));
  for (const [kind, type] of Object.entries(kinds)) {
    const group = element("section", "relation-group");
    group.style.setProperty("--tone", type.color);
    const list = person.related.filter(edge => edge.kind === kind)
      .sort((a, b) => other(a, person.id).label.localeCompare(other(b, person.id).label, "ru"));
    group.append(element("h3", "", `${type.name} (${list.length})`));
    if (!list.length) continue;
    for (const edge of list) {
      const neighbor = other(edge, person.id);
      const disclosure = element("details", "relation-disclosure");
      const summary = element("summary", "relation-row");
      const label = element("span", "", neighbor.label);
      label.append(element("small", "", edge.display_label || type.singular));
      const arrow = svg("svg", { class: "relation-chevron", viewBox: "0 0 24 24", "aria-hidden": "true" });
      arrow.append(svg("path", { d: "m6 9 6 6 6-6" }));
      summary.append(portrait(neighbor), label, arrow);
      const content = element("div", "relation-content");
      const a = edge.attributes;
      if (a.description) content.append(element("p", "relation-summary", a.description));
      const period = relationshipPeriod(a);
      if (period) content.append(element("p", "relation-dates meta", period));
      const profile = element("button", "relation-profile-link", "Открыть профиль");
      profile.type = "button";
      profile.addEventListener("click", () => focusPerson(neighbor));
      content.append(profile);
      disclosure.append(summary, content);
      group.append(disclosure);
    }
    details.append(group);
  }
}

function renderEdge(edge) {
  const type = kinds[edge.kind];
  const pair = element("div", "people-pair");
  for (const id of [edge.source, edge.target]) {
    const person = people.get(id);
    const button = element("button", "participant");
    button.type = "button";
    button.append(portrait(person), element("span", "", person.label));
    button.addEventListener("click", () => focusPerson(person));
    pair.append(button);
  }
  const heading = panelHeading(edge.display_label || type.singular);
  heading.classList.add("relation-kind");
  heading.style.setProperty("--tone", type.color);
  const a = edge.attributes;
  details.append(pair, heading);
  if (a.description) details.append(element("p", "", a.description));
  const period = relationshipPeriod(a);
  if (period) details.append(element("p", "meta edge-meta", period));
}

function focusPerson(person, trigger) {
  showDetails("person", person.id, trigger);
  views.value = person.component;
  const mapBox = network.getBoundingClientRect();
  const panelBox = inspector.getBoundingClientRect();
  const centerX = mobile.matches ? width * .50 : clamp((panelBox.left - mapBox.left) * .53, width * .23, width * .70);
  const centerY = mobile.matches ? clamp(panelBox.top - mapBox.top - 65, 75, height * .42) : height * .46;
  const scale = mobile.matches ? 1.16 : 1.55;
  setView({ x: centerX - person.x * scale, y: centerY - person.y * scale, k: scale });
  $("close").focus({ preventScroll: true });
}

for (const [kind, type] of Object.entries(kinds)) {
  const button = element("button", "filter", type.name);
  button.type = "button";
  button.dataset.kind = kind;
  button.style.setProperty("--tone", type.color);
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => {
    focusedKind = focusedKind === kind ? null : kind;
    filters.classList.toggle("has-focus", Boolean(focusedKind));
    for (const control of filters.children) {
      control.setAttribute("aria-pressed", String(control.dataset.kind === focusedKind));
    }
    refreshSelection();
  });
  filters.append(button);
}
for (const [label, value] of [
  ["медийные личности", people.size],
  ["зафиксированных связей", edges.length],
  ["типа взаимоотношений", new Set(edges.map(edge => edge.kind)).size]
]) {
  const counter = element("div", "stat");
  counter.append(element("dt", "", label), element("dd", "", value));
  $("stats").append(counter);
}

function normalize(text) {
  return text.toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function rank(person, query) {
  const a = person.attributes;
  const values = [person.label, a.label, a.real_name, ...(person.aliases || []), a.profile_url?.split("/").filter(Boolean).at(-1)].filter(Boolean);
  for (const match of (a.description || "").matchAll(/\(([^()]{2,24})\)/g)) values.push(match[1]);
  const normalized = values.map(normalize);
  let score = Infinity;
  for (const name of normalized) {
    if (name === query) score = Math.min(score, 0);
    else if (name.startsWith(query)) score = Math.min(score, 1);
    else if (name.split(" ").some(word => word.startsWith(query))) score = Math.min(score, 2);
    else if (name.includes(query)) score = Math.min(score, 3);
    else if (name.replaceAll(" ", "").includes(query.replaceAll(" ", ""))) score = Math.min(score, 4);
  }
  return score;
}

let searchItems = [];
let searchIndex = -1;
function closeSearch() {
  suggestions.hidden = true;
  search.setAttribute("aria-expanded", "false");
  search.removeAttribute("aria-activedescendant");
  searchIndex = -1;
}
function markSearch(index) {
  searchIndex = index;
  searchItems.forEach((_, i) => $(`result-${i}`)?.setAttribute("aria-selected", String(index === i)));
  if (index >= 0) {
    search.setAttribute("aria-activedescendant", `result-${index}`);
    $(`result-${index}`).scrollIntoView({ block: "nearest" });
  }
}
function selectSearch(person) {
  search.value = person.label;
  closeSearch();
  if (mobile.matches) $("map").scrollIntoView({ block: "start" });
  focusPerson(person, search);
}
function suggest() {
  const query = normalize(search.value);
  if (!query) return closeSearch();
  searchItems = [...people.values()].map(person => ({ person, score: rank(person, query) }))
    .filter(result => Number.isFinite(result.score))
    .sort((a, b) => a.score - b.score || b.person.related.length - a.person.related.length)
    .slice(0, 8).map(result => result.person);
  suggestions.replaceChildren();
  searchIndex = -1;
  search.removeAttribute("aria-activedescendant");
  if (!searchItems.length) {
    const empty = element("p", "empty-search", "Совпадений нет");
    empty.setAttribute("role", "status");
    suggestions.append(empty);
  }
  searchItems.forEach((person, i) => {
    const item = element("div", "suggestion");
    item.id = `result-${i}`;
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", "false");
    const text = element("span", "", person.label);
    const real = person.attributes.real_name;
    if (real && normalize(real) !== normalize(person.label)) text.append(element("em", "", real));
    item.append(portrait(person), text);
    item.addEventListener("click", () => selectSearch(person));
    suggestions.append(item);
  });
  suggestions.hidden = false;
  search.setAttribute("aria-expanded", "true");
}
search.addEventListener("input", suggest);
search.addEventListener("focus", suggest);
search.addEventListener("keydown", event => {
  if (event.key === "Escape" && !suggestions.hidden) {
    event.stopPropagation();
    closeSearch();
  }
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (suggestions.hidden) suggest();
    if (!searchItems.length || suggestions.hidden) return;
    event.preventDefault();
    const length = searchItems.length;
    const step = event.key === "ArrowDown" ? 1 : -1;
    markSearch(searchIndex < 0 && step === -1 ? length - 1 : (searchIndex + step + length) % length);
  }
});
$("search-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!normalize(search.value)) {
    search.focus();
    return;
  }
  if (suggestions.hidden) suggest();
  const person = searchItems[Math.max(0, searchIndex)];
  if (person) selectSearch(person);
});
document.addEventListener("pointerdown", event => {
  if (!event.target.closest(".search")) closeSearch();
});
search.closest(".search").addEventListener("focusout", () => queueMicrotask(() => {
  if (!search.closest(".search").contains(document.activeElement)) closeSearch();
}));
suggestions.addEventListener("mousedown", event => event.preventDefault());

function zoomAt(anchor, factor, initial = view, previousAnchor = anchor) {
  const k = clamp(initial.k * factor, Math.min(.09, fit(componentBounds.get("all")).k), 6.5);
  const ratio = k / initial.k;
  return { x: anchor.x - (previousAnchor.x - initial.x) * ratio, y: anchor.y - (previousAnchor.y - initial.y) * ratio, k };
}
function zoomButton(factor) {
  const box = area();
  setView(zoomAt({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, factor));
}
$("plus").addEventListener("click", () => zoomButton(1.33));
$("minus").addEventListener("click", () => zoomButton(1 / 1.33));
$("show-labels").addEventListener("click", () => {
  revealNames = !revealNames;
  $("show-labels").setAttribute("aria-pressed", String(revealNames));
  drawLabels();
});
function resetView() {
  closeDetails();
  const overview = fit(componentBounds.get(views.value));
  setView(overview);
}
views.addEventListener("change", resetView);
$("reset").addEventListener("click", resetView);
$("close").addEventListener("click", () => closeDetails(true));
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeDetails(true);
});

function localPoint(event) {
  const box = network.getBoundingClientRect();
  return { x: event.clientX - box.left, y: event.clientY - box.top };
}
network.addEventListener("wheel", event => {
  event.preventDefault();
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
  setView(zoomAt(localPoint(event), Math.exp(-clamp(delta, -220, 220) * .0024)), false);
}, { passive: false });

function activate(target) {
  const person = target?.closest("[data-person]");
  const edge = target?.closest("[data-edge]");
  if (person) {
    showDetails("person", person.dataset.person, person);
    $("close").focus({ preventScroll: true });
  } else if (edge) {
    showDetails("edge", edge.dataset.edge, edge);
    $("close").focus({ preventScroll: true });
  } else closeDetails();
}

network.addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    activate(event.target);
  }
});
const pointers = new Map();
let gesture = null;
function gestureState(target, dragged = false) {
  const [a, b] = pointers.values();
  return {
    center: b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a,
    distance: b ? Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) : 1,
    view: { ...view }, target, dragged
  };
}
network.addEventListener("pointerdown", event => {
  if (event.button !== 0 || pointers.size >= 2) return;
  cancelAnimationFrame(animation);
  pointers.set(event.pointerId, localPoint(event));
  gesture = gestureState(event.target, pointers.size > 1);
  network.setPointerCapture(event.pointerId);
});
network.addEventListener("pointermove", event => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, localPoint(event));
  const current = gestureState();
  const dx = current.center.x - gesture.center.x;
  const dy = current.center.y - gesture.center.y;
  if (!gesture.dragged && Math.hypot(dx, dy) < 5) return;
  gesture.dragged = true;
  network.classList.add("dragging");
  setView(zoomAt(current.center, current.distance / gesture.distance, gesture.view, gesture.center), false);
});
function endPointer(event) {
  if (!pointers.delete(event.pointerId)) return;
  if (pointers.size) {
    gesture = gestureState(null, true);
    return;
  }
  if (event.type === "pointerup" && !gesture.dragged) activate(gesture.target);
  gesture = null;
  network.classList.remove("dragging");
}
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) network.addEventListener(type, endPointer);

new ResizeObserver(() => {
  const box = network.getBoundingClientRect();
  if (box.width === width && box.height === height) return;
  width = box.width;
  height = box.height;
  const overview = fit(componentBounds.get(views.value));
  if (selection?.type === "person") focusPerson(people.get(selection.id));
  else setView(overview, false);
}).observe(network);





