"use strict";

const PORTALES = { idealista: "Idealista", fotocasa: "Fotocasa", habitaclia: "Habitaclia", pisoscom: "pisos.com", otro: "Otro" };
const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 0 });
const fecha = (iso) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short" });

const state = { tab: "cumplen", zone: "", minScore: 0, sort: "score", data: [] };

try {
  const saved = JSON.parse(localStorage.getItem("vigilante-filtros") || "{}");
  Object.assign(state, saved);
} catch {}

function persist() {
  try {
    const { tab, zone, minScore, sort } = state;
    localStorage.setItem("vigilante-filtros", JSON.stringify({ tab, zone, minScore, sort }));
  } catch {}
}

const firstPrice = (l) => l.priceHistory[0]?.price ?? l.price;
const totalDrop = (l) => (l.price != null && firstPrice(l) != null ? firstPrice(l) - l.price : 0);
const eurm2 = (l) => (l.price && l.m2 ? l.price / l.m2 : null);
const recentDrop = (l) => l.lastPriceDrop && Date.now() - new Date(l.lastPriceDrop).getTime() < 30 * 86400000;

const TABS = {
  cumplen: (l) => l.meetsCriteria && !l.duplicateOf && l.flags.length === 0,
  bajadas: (l) => totalDrop(l) > 0 && !l.duplicateOf,
  todos: () => true,
  descartados: (l) => !l.meetsCriteria || l.flags.length > 0,
};

const SORTS = {
  score: (a, b) => (b.score ?? -1) - (a.score ?? -1) || b.lastSeen.localeCompare(a.lastSeen),
  recent: (a, b) => b.firstSeen.localeCompare(a.firstSeen),
  price: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
  eurm2: (a, b) => (eurm2(a) ?? Infinity) - (eurm2(b) ?? Infinity),
  drop: (a, b) => totalDrop(b) - totalDrop(a),
};

async function load() {
  const [listings, criterios] = await Promise.all([
    fetch("listings.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : { updatedAt: null, listings: {} })),
    fetch("criterios.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
  ]);
  state.data = Object.values(listings.listings);

  const sub = document.getElementById("sub");
  const crit = criterios
    ? `≥ ${criterios.metrosMinimos} m² · ≥ ${criterios.habitacionesMinimas} hab.${criterios.piscinaObligatoria ? " · piscina" : ""}${criterios.precioMaximo ? ` · ≤ ${eur.format(criterios.precioMaximo)}` : ""}`
    : "";
  sub.textContent = `${crit}${listings.updatedAt ? ` · Actualizado ${new Date(listings.updatedAt).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" })}` : " · Sin datos todavía"}`;

  const zoneSel = document.getElementById("f-zone");
  for (const z of criterios?.zonas ?? []) zoneSel.add(new Option(z.nombre, z.nombre));
  zoneSel.value = state.zone;
  document.getElementById("f-score").value = String(state.minScore);
  document.getElementById("f-sort").value = state.sort;

  renderStats();
  render();
}

function renderStats() {
  const d = state.data.filter((l) => !l.duplicateOf);
  const cumplen = d.filter(TABS.cumplen);
  const items = [
    ["Pisos vistos", d.length],
    ["Cumplen", cumplen.length],
    ["Bajadas últimos 30 días", d.filter(recentDrop).length],
  ];
  const conM2 = cumplen.map(eurm2).filter(Boolean).sort((a, b) => a - b);
  if (conM2.length) items.push(["€/m² mediano (cumplen)", num.format(conM2[Math.floor(conM2.length / 2)])]);
  document.getElementById("stats").replaceChildren(
    ...items.map(([k, v]) => {
      const s = document.createElement("span");
      s.className = "stat";
      s.append(`${k}: `);
      const b = document.createElement("b");
      b.textContent = v;
      s.append(b);
      return s;
    }),
  );
}

function render() {
  for (const btn of document.querySelectorAll("#tabs button")) {
    btn.setAttribute("aria-selected", String(btn.dataset.tab === state.tab));
    btn.querySelector(".n").textContent = state.data.filter(TABS[btn.dataset.tab]).length;
  }
  const rows = state.data
    .filter(TABS[state.tab])
    .filter((l) => !state.zone || l.zone === state.zone)
    .filter((l) => (l.score ?? 0) >= state.minScore)
    .sort(SORTS[state.sort]);

  const list = document.getElementById("list");
  if (!rows.length) {
    const p = document.createElement("p");
    p.className = "empty";
    p.textContent = state.data.length ? "Ningún piso con estos filtros." : "Aún no hay pisos. Llegarán con las próximas alertas.";
    list.replaceChildren(p);
    return;
  }
  list.replaceChildren(...rows.map(card));
}

function li(text, cls) {
  const el = document.createElement("li");
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

function bool(label, v) {
  if (v === true) return li(label, "yes");
  if (v === false) return li(`Sin ${label.toLowerCase()}`, "no");
  return li(`${label} ?`, "unk");
}

function card(l) {
  const node = document.getElementById("card").content.firstElementChild.cloneNode(true);
  if (l.duplicateOf) node.classList.add("dup");

  const a = node.querySelector(".title a");
  a.href = l.url;
  a.textContent = l.title;
  node.querySelector(".meta").textContent = [l.zone ?? l.rawZone ?? "Zona desconocida", PORTALES[l.portal]].join(" · ");

  const sc = node.querySelector(".score");
  sc.textContent = l.score ?? "–";
  if (l.score != null) sc.classList.add(l.score < 5 ? "lo" : l.score < 7 ? "mid" : "hi");

  node.querySelector(".price").textContent = l.price != null ? eur.format(l.price) : "Precio ?";
  const m2p = eurm2(l);
  node.querySelector(".eurm2").textContent = m2p ? `${num.format(m2p)} €/m²` : "";
  const drop = totalDrop(l);
  if (drop > 0) node.querySelector(".drop").textContent = `↓ ${eur.format(drop)} (${((drop / firstPrice(l)) * 100).toFixed(1)} %)`;

  const facts = node.querySelector(".facts");
  for (const f of l.flags) facts.append(li(f, "flag"));
  facts.append(
    l.m2 != null ? li(`${l.m2} m²`, l.failed.some((x) => x.includes("m²")) ? "no" : "") : li("m² ?", "unk"),
    l.rooms != null ? li(`${l.rooms} hab.`, l.failed.some((x) => x.includes("habitaciones")) ? "no" : "") : li("hab. ?", "unk"),
  );
  if (l.baths != null) facts.append(li(`${l.baths} baño${l.baths === 1 ? "" : "s"}`));
  if (l.floor) facts.append(li(l.floor));
  facts.append(bool("Piscina", l.hasPool), bool("Ascensor", l.hasLift), bool("Garaje", l.hasParking));
  if (l.newBuild) facts.append(li("Obra nueva"));
  for (const f of l.failed) if (f === "Fuera de tus zonas" || f === "Por encima del presupuesto") facts.append(li(f, "no"));

  node.querySelector(".summary").textContent = l.summary ?? "";
  node.querySelector(".pros").append(...l.pros.map((t) => li(t)));
  node.querySelector(".cons").append(...l.cons.map((t) => li(t)));

  if (l.priceHistory.length > 1) node.querySelector(".chart").append(sparkline(l.priceHistory));

  const foot = node.querySelector(".foot");
  const parts = [`Visto el ${fecha(l.firstSeen)}`];
  if (l.missing.length) parts.push(`Por confirmar: ${l.missing.join(", ")}`);
  foot.textContent = parts.join(" · ");
  if (l.duplicateOf) {
    const orig = state.data.find((x) => x.key === l.duplicateOf);
    foot.append(" · Parece el mismo piso que ");
    const link = document.createElement("a");
    link.href = orig?.url ?? "#";
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = orig ? PORTALES[orig.portal] : "otro anuncio";
    foot.append(link);
  }
  return node;
}

function sparkline(history) {
  const ns = "http://www.w3.org/2000/svg";
  const W = 300, H = 56, P = 6, LBL = 12;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Historial de precio: ${history.map((h) => `${fecha(h.date)} ${eur.format(h.price)}`).join(", ")}`);

  const prices = history.map((h) => h.price);
  const min = Math.min(...prices), max = Math.max(...prices);
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(1, history.length - 1);
  const y = (p) => (max === min ? (H - LBL) / 2 : P + ((max - p) * (H - LBL - 2 * P)) / (max - min));

  const path = document.createElementNS(ns, "polyline");
  path.setAttribute("class", "line");
  path.setAttribute("vector-effect", "non-scaling-stroke");
  path.setAttribute("points", history.map((h, i) => `${x(i)},${y(h.price)}`).join(" "));
  svg.append(path);

  history.forEach((h, i) => {
    const c = document.createElementNS(ns, "circle");
    c.setAttribute("class", "dot");
    c.setAttribute("cx", x(i));
    c.setAttribute("cy", y(h.price));
    c.setAttribute("r", 2.5);
    const t = document.createElementNS(ns, "title");
    t.textContent = `${fecha(h.date)}: ${eur.format(h.price)}`;
    c.append(t);
    svg.append(c);
  });
  for (const [i, anchor] of [[0, "start"], [history.length - 1, "end"]]) {
    const t = document.createElementNS(ns, "text");
    t.setAttribute("x", i === 0 ? P : W - P);
    t.setAttribute("y", H - 1);
    t.setAttribute("text-anchor", anchor);
    t.textContent = `${fecha(history[i].date)} · ${eur.format(history[i].price)}`;
    svg.append(t);
  }
  return svg;
}

document.getElementById("tabs").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-tab]");
  if (!btn) return;
  state.tab = btn.dataset.tab;
  persist();
  render();
});
document.getElementById("f-zone").addEventListener("change", (e) => { state.zone = e.target.value; persist(); render(); });
document.getElementById("f-score").addEventListener("change", (e) => { state.minScore = Number(e.target.value); persist(); render(); });
document.getElementById("f-sort").addEventListener("change", (e) => { state.sort = e.target.value; persist(); render(); });

load().catch((err) => {
  document.getElementById("sub").textContent = "No se pudieron cargar los datos.";
  console.error(err);
});
