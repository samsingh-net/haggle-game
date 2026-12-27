// Puts the illustrations from art.js into the page.
//
// app.js never draws pictures itself. It marks the places they go, and this
// module fills them whenever those marks appear or change:
//
//   .portrait[data-scenario][data-look]   a neighbour's face; data-expression picks the face
//   [data-art="stall"]                    the stall scene with the neighbour in front (same data-*)
//   [data-art="item"][data-scenario]      the item for sale
//   [data-art="logo"]                     the Haggle mark
//   [data-art="stamp"][data-kind]         SOLD ("deal"), PACKED UP ("packed") or WALKED
//
// data-look is the neighbour's look as JSON (from the server's scenario view).
// Whatever the element held before (an emoji) stays as the fallback when a
// picture can't be drawn. Every name here starts with artUi because the demo
// bundles this file into one scope with the rest of the app.

import { artPortrait, artItem, artScene, artLogo, artStamp, artToElement, artToString } from './art.js';

const ARTUI_SELECTOR = '.portrait[data-scenario], [data-art]';
const ARTUI_WATCHED = ['data-scenario', 'data-look', 'data-expression', 'data-kind', 'data-art'];

function artUiLook(node) {
  try {
    const look = JSON.parse(node.getAttribute('data-look') || 'null');
    return look && typeof look === 'object' ? look : null;
  } catch {
    return null;
  }
}

/** What to draw in one host, as [key, trees] or null when nothing can be drawn. */
function artUiPlan(node) {
  const kind = node.getAttribute('data-art') || (node.classList.contains('portrait') ? 'portrait' : '');
  if (kind === 'logo') return ['logo', [artLogo()]];
  if (kind === 'stamp') {
    const result = node.getAttribute('data-kind');
    if (!result) return null; // the result isn't in yet
    return [`stamp:${result}`, [artStamp(result)]];
  }
  const id = node.getAttribute('data-scenario') || '';
  if (kind === 'item') return id ? [`item:${id}`, [artItem(id)]] : null;
  const look = artUiLook(node);
  if (!look) return null;
  const face = artPortrait(look, node.getAttribute('data-expression') || 'neutral');
  const key = `${kind}:${id}:${node.getAttribute('data-expression') || 'neutral'}:${node.getAttribute('data-look')}`;
  if (kind === 'stall') return [key, [artScene(look), face]];
  if (kind === 'portrait') return [key, [face]];
  return null;
}

export function artUiFill(node) {
  let plan;
  try {
    plan = artUiPlan(node);
  } catch {
    plan = null; // a bad look or an unknown item: keep the fallback
  }
  if (!plan) return;
  const [key, trees] = plan;
  const before = node.getAttribute('data-art-drawn');
  if (before === key) return;
  const els = trees.map((t) => artToElement(t)).filter(Boolean);
  if (!els.length) return;
  if (els[1]) els[1].classList.add('art-front'); // the face in front of a stall
  node.replaceChildren(...els);
  node.setAttribute('data-art-drawn', key);
  node.classList.add('has-art');
  // A new face on the same neighbour pops; a stamp lands; a first draw doesn't move.
  const sameWho = before && before.split(':').slice(0, 2).join(':') === key.split(':').slice(0, 2).join(':');
  if (key.startsWith('stamp:')) els[0].classList.add('art-stamp-in');
  else if (sameWho) els[els.length - 1].classList.add('art-pop');
}

export function artUiScan(root = document) {
  if (root.matches?.(ARTUI_SELECTOR)) artUiFill(root);
  root.querySelectorAll?.(ARTUI_SELECTOR).forEach(artUiFill);
}

let artUiQueued = false;
function artUiQueue() {
  if (artUiQueued) return;
  artUiQueued = true;
  queueMicrotask(() => {
    artUiQueued = false;
    artUiScan();
  });
}

/** An illustration as an <img>-ready data URL, for the share card's canvas. */
export function artUiDataUrl(kind, scenario, expression = 'neutral') {
  try {
    let tree = null;
    if (kind !== 'item' && kind !== 'stamp' && !scenario.look) return null; // never a made-up face
    if (kind === 'item') tree = artItem(scenario.id);
    if (kind === 'stamp') tree = artStamp(scenario.id);
    if (kind === 'scene') tree = artScene(scenario.look);
    if (kind === 'portrait') tree = artPortrait(scenario.look, expression);
    if (!tree) return null;
    const [, , w, h] = String(tree.attrs.viewBox).split(' ');
    const svg = artToString({ ...tree, attrs: { ...tree.attrs, width: w, height: h } });
    return svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null;
  } catch {
    return null;
  }
}

function artUiStart() {
  artUiScan();
  if (typeof MutationObserver !== 'function') return; // drawn once, then left as is
  new MutationObserver(artUiQueue).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ARTUI_WATCHED });
}

globalThis.haggleArt = { dataUrl: artUiDataUrl };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', artUiStart, { once: true });
else artUiStart();
