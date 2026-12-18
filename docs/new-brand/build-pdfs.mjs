// Builds the four doc PDFs (user manual + staff tutorial, each in English and
// Greek) from the HTML sources in docs/.
//
// The screenshots in docs/screenshots are already Greek/EUR (they show the app
// running in el-GR). The English PDFs therefore carry English prose around
// Greek UI screenshots, which is the honest combination: the prose is ours, the
// screens are the real product.
//
// The Greek PDFs need translated prose. The translation tables in
// /tmp/pdfbuild/el_*.json are indexed against a flat walk of the source's
// text-bearing elements, so the renderer must reproduce exactly that walk.
//
// A regex-based rewrite is not safe here: the source nests a <pre> code block
// inside an <li> and puts another <pre> directly under <main>. A flat regex
// match on the <li> runs past the end of the <pre> and swallows it, so the
// code block vanished from the PDF. parse5 gives us a real tree instead.
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parse, parseFragment, serialize } from "parse5";

import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
const DOCS = resolve(HERE, "..");
const OUT = HERE;

const SPECS = [
  {
    html: "estiasipos-manual.html",
    title: "estiasipos-user-manual",
    el: "el_manual.json",
    // The cover block is a single node whose children each carry their own
    // text (a heading, four paragraphs, a "Contents" heading and the TOC
    // list). Translating it as one string would flatten that structure, so
    // the parts are given individually.
    coverParts: {
      0: {
        children: [
          "EstiasiPOS",
          "Εγχειρίδιο Χρήσης",
          "Ένα ολοκληρωμένο σύστημα διαχείρισης εστιατορίου — POS εστίασης, οθόνη κουζίνας, κρατήσεις, επιβράβευση πελατών, αποθήκη και προμήθειες — για ένα εστιατόριο ή ένα υποκατάστημα.",
          "Έκδοση 1.4.0 · Τελευταία ενημέρωση 19 Αυγούστου 2026",
          "EstiasiPOS — παράγωγο του Nodedr OrderRestro",
          "Περιεχόμενα",
        ],
        // The TOC entries live inside the cover <div>, so they are not nodes
        // of their own and have to be translated here.
        items: [
          [
            "Πρώτα βήματα και ρόλοι",
            "Σύνδεση",
            "Πίνακας ελέγχου",
            "Διαχείριση μενού",
            "Τραπέζια και κάτοψη",
            "Παραγγελίες (Point of Sale)",
            "Οθόνη κουζίνας και KOT",
            "Ταμείο και χρέωση",
            "Κρατήσεις και λίστα αναμονής",
            "Παραγγελίες μέσω QR",
            "Πελάτες, επιβράβευση και δωροκάρτες",
            "Αποθήκη και προμήθειες",
            "Ρυθμίσεις — προσωπικό, ρόλοι και αρχείο ελέγχου",
          ],
        ],
      },
    },
  },
  {
    html: "staff-access-tutorial.html",
    title: "staff-access-tutorial",
    el: "el_tutorial.json",
    // A .pair grid holds two <figure>s, so the walk sees them as one node
    // with two captions. They are translated individually here.
    coverParts: {
      46: {
        figures: [
          "Τηλέφωνο (375 px).",
          "Η σκοτεινή λειτουργία είναι σχεδιασμένη ξεχωριστά, όχι ανεστραμμένη.",
        ],
      },
      56: {
        figures: [
          "Ρόλος = ακολουθείς τον ρόλο. Επιτρέπεται = το προσθέτεις. Αποκλείεται = το αφαιρείς.",
          "Ίδιο παράθυρο στη σκοτεινή λειτουργία.",
        ],
      },
    },
  },
];

/** The tags the translation tables cover. */
const WANT = new Set(["h1", "h2", "h3", "p", "li", "td", "th", "figcaption", "div"]);

function isElement(node) {
  return node && node.tagName;
}

function childNodes(node) {
  return node.childNodes || [];
}

function textOf(node) {
  let out = "";
  for (const c of childNodes(node)) {
    if (c.nodeName === "#text") out += c.value;
    else if (isElement(c)) out += " " + textOf(c);
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * The flat, document-order list of text-bearing elements — the same walk the
 * translation tables were built against.
 */
function collectNodes(root) {
  const out = [];
  const walk = (node) => {
    for (const c of childNodes(node)) {
      if (!isElement(c)) continue;
      if (WANT.has(c.tagName)) {
        const t = textOf(c);
        if (t) out.push({ node: c, tag: c.tagName, text: t });
        // Do not descend: a matching element is one node, and its children
        // are part of it. This is the same walk the translation tables use.
        continue;
      }
      walk(c);
    }
  };
  walk(root);
  return out;
}

/**
 * Replace the text of an element with `text`, keeping every child element
 * (code, strong, em, pre, table…) in place.
 *
 * The translation is put into the element's first text node; any further text
 * nodes are emptied. Nested elements keep their own content, so a <pre> code
 * block inside an <li> survives.
 *
 * `parts` is optional: when the element has several child elements that each
 * carry their own translation (a cover block with a heading, paragraphs and a
 * list), the translation is split into that many pieces and each child gets
 * its own piece.
 */
function setText(el, text, parts) {
  const kids = childNodes(el);
  const elems = kids.filter(isElement);
  if (parts && elems.length === parts.length) {
    // One piece per child element: write it into that child's own first text
    // node so the structure (headings, paragraphs, list items) survives.
    // A null part means "leave this child alone" - it is translated through
    // its own nodes (a TOC list, for example).
    for (let i = 0; i < elems.length; i++) {
      if (parts[i] === null) {
        // A list: translate each of its <li>s individually.
        if (parts.toc) {
          const items = elems[i].childNodes.filter((c) => isElement(c) && c.tagName === "li");
          for (let j = 0; j < items.length && j < parts.toc.length; j++) {
            setText(items[j], parts.toc[j]);
          }
        }
        continue;
      }
      setText(elems[i], parts[i]);
    }
    return;
  }
  // The node may carry inline markup of its own: <code> around a sample
  // value, <strong> around a UI label. The translation already contains its
  // own inline markup, so the node's children are replaced by the parsed
  // translation - otherwise the English labels inside <strong> would survive
  // next to the Greek sentence.
  //
  // Block children are the exception: a <pre> code block inside an <li> is
  // content, not prose, and has to be kept.
  const frag = parseFragment(text);
  const newNodes = frag.childNodes.map((c) => ({ ...c, parentNode: el }));
  for (const c of newNodes) if (c.tagName) c.parentNode = el;

  const blocks = kids.filter(
    (c) => isElement(c) && (c.tagName === "pre" || c.tagName === "table" || c.tagName === "figure"),
  );
  el.childNodes = [...newNodes, ...blocks];
}

function clearText(el) {
  for (const c of childNodes(el)) {
    if (c.nodeName === "#text") c.value = "";
    else if (isElement(c)) clearText(c);
  }
}

/**
 * Put a translation into an element, keeping any inline markup it contains.
 *
 * A translation may legitimately carry inline markup the source node had too
 * - `<code>` around a sample value, for example. Escaping that would print
 * the tag, so the translation is parsed as a fragment and its nodes replace
 * the element's text. Anything that is not markup stays plain text.
 */
function applyText(el, text) {
  const frag = parseFragment(text);
  const kids = frag.childNodes.map((c) => ({ ...c, parentNode: el }));
  el.childNodes = kids;
  for (const c of kids) if (c.tagName) c.parentNode = el;
}

/** English build: euro instead of rupee, and the India-only wording adapted. */
function toEnglish(html) {
  return html
    .replace(/₹/g, "€")
    .replace(/Rs\.250\/-/g, "4.500,00 €")
    .replace(
      /It understands Indian formats:[\s\S]*?check-digit test\)\./,
      "It understands Greek and Indian formats: <code>03/11/2026</code>, <code>3 Nov 2026</code>, <code>4.500,00 €</code>, <code>Σύνολο: 4.500,00 €</code>, ΦΠΑ lines, and ΑΦΜ (with a check-digit test). Anything it cannot find or doubts is listed in an amber note so you review it instead of trusting it.",
    )
    .replace(
      /Make sure the pasted text includes a line like <code>Invoice No: 123<\/code>/,
      "Make sure the pasted text includes a line like <code>Αρ. τιμολογίου: 123</code>",
    )
    .replace(
      /<td>GSTIN warning<\/td>\s*<td>([\s\S]*?)<\/td>/,
      "<td>ΑΦΜ warning</td><td>The 9th character did not match. Compare it with the invoice; one wrong character is the usual cause.</td>",
    )
    .replace(/phone, GST number/, "phone, ΑΦΜ (tax number)");
}

async function render(html, outPath, tmpName) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  // The HTML references its screenshots relatively ("screenshots/foo.png"), so
  // it has to be loaded from the docs/ directory. setContent() would leave the
  // page without a base URL and every image would render as its alt text.
  // The temp file must sit next to docs/screenshots/, or the relative image
  // paths would not resolve.
  const tmp = resolve(DOCS, tmpName);
  writeFileSync(tmp, html);
  await page.goto("file://" + tmp, { waitUntil: "networkidle" });
  await page.emulateMedia({ media: "print" });
  await page.pdf({
    path: outPath,
    format: "A4",
    printBackground: true,
    margin: { top: "16mm", bottom: "16mm", left: "15mm", right: "15mm" },
    displayHeaderFooter: true,
    headerTemplate: "<div></div>",
    footerTemplate:
      '<div style="width:100%;font-size:8px;color:#6b7280;padding:0 15mm;display:flex;justify-content:space-between;"><span class="title"></span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
  });
  await browser.close();
}

mkdirSync(OUT, { recursive: true });

for (const spec of SPECS) {
  const raw = readFileSync(resolve(DOCS, spec.html), "utf8");

  // --- English ---
  const enHtml = toEnglish(raw);
  await render(enHtml, resolve(OUT, `${spec.title}.pdf`), `${spec.title}-en.html`);
  console.log("EN ->", `${spec.title}.pdf`);

  // --- Greek ---
  const translation = JSON.parse(readFileSync(resolve(HERE, spec.el), "utf8"));
  const doc = parse(raw);
  const nodes = collectNodes(doc);
  if (nodes.length !== translation.length) {
    throw new Error(
      `${spec.html}: ${nodes.length} text nodes but ${translation.length} translations`,
    );
  }
  // Translate from the end backwards: setText can change the text of a node,
  // but never the node list, so order does not matter — still, walking back
  // keeps the indices stable if a future edit changes the walk.
  for (let i = nodes.length - 1; i >= 0; i--) {
    const parts = spec.coverParts?.[i];
    if (parts) {
      // A block whose children each carry their own text: the cover (heading,
      // paragraphs, a TOC list) or a .pair grid (two figures with two
      // captions). The whole-block translation string is not used here - each
      // child gets its own text instead.
      const kids = nodes[i].node.childNodes || [];
      const elems = kids.filter(isElement);
      for (let j = 0; j < elems.length; j++) {
        const child = elems[j];
        if (child.tagName === "ol" || child.tagName === "ul") {
          // A list: each <li> is one entry.
          const items = (child.childNodes || []).filter(
            (c) => isElement(c) && c.tagName === "li",
          );
          for (let k = 0; k < items.length && k < (parts.items?.[j] || []).length; k++) {
            setText(items[k], parts.items[j][k]);
          }
        } else if (child.tagName === "figure") {
          // A figure: its <figcaption> is the caption.
          const cap = (child.childNodes || []).find(
            (c) => isElement(c) && c.tagName === "figcaption",
          );
          const text = parts.figures?.[j];
          if (cap && text) setText(cap, text);
        } else {
          const text = parts.children?.[j];
          if (text) setText(child, text);
        }
      }
      continue;
    }
    setText(nodes[i].node, translation[i]);
  }
  const elHtml = serialize(doc)
    .replace('<html lang="en">', '<html lang="el">')
    .replace(/₹/g, "€");
  writeFileSync(resolve(HERE, `${spec.title}-el.html`), elHtml);
  await render(elHtml, resolve(OUT, `${spec.title}-el.pdf`), `${spec.title}-el.html`);
  console.log("EL ->", `${spec.title}-el.pdf`);
}

console.log("done");
