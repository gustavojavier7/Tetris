#!/usr/bin/env node
'use strict';

/**
 * Lightweight palette check for the Tengen skin.
 * Fails when surfaces are near-black, blend together, or text misses WCAG AA.
 * No extra dependencies: Node built-ins only.
 */

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const tengenCss = fs.readFileSync(path.join(root, 'tetris-tengen.css'), 'utf8');
const baseCss = fs.readFileSync(path.join(root, 'tetris.css'), 'utf8');

const failures = [];

function fail(message) {
  failures.push(message);
}

function parseHex(value) {
  if (!value) return null;
  const raw = String(value).trim();
  const hex = raw.match(/#([0-9a-fA-F]{3,8})\b/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (h.length >= 6) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: 1,
      };
    }
  }
  const rgb = raw.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] === undefined ? 1 : Number(rgb[4]),
    };
  }
  return null;
}

function channel(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(color) {
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function composite(fg, bg) {
  const a = fg.a == null ? 1 : fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function hexOf(color) {
  const to = (n) => Math.round(n).toString(16).padStart(2, '0');
  return `#${to(color.r)}${to(color.g)}${to(color.b)}`;
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@import[^;]+;/g, '');
}

function extractVars(css) {
  const vars = {};
  const re = /--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = re.exec(css))) {
    vars[`--${match[1]}`] = match[2].trim();
  }
  return vars;
}

function resolveValue(value, vars) {
  if (!value) return value;
  return value
    .replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_, name) => vars[name] || '')
    .replace(/\s*!important/gi, '')
    .trim();
}

function selectorMatches(selector, selectorPart) {
  if (selector === selectorPart) return true;
  if (selectorPart.startsWith('.')) {
    return selector === selectorPart || selector.endsWith(` ${selectorPart}`) || selector.includes(`${selectorPart} `) || selector.includes(`${selectorPart}:`) || selector.includes(`${selectorPart}.`);
  }
  return selector.split(/\s+/).includes(selectorPart) && selector === selectorPart;
}

function ruleBodies(css, selectorPart) {
  const cleaned = stripComments(css);
  const bodies = [];
  const re = /([^{}]+)\{([^{}]+)\}/g;
  let match;
  while ((match = re.exec(cleaned))) {
    const selectors = match[1].split(',').map((s) => s.trim());
    if (selectors.some((s) => selectorMatches(s, selectorPart))) {
      bodies.push(match[2]);
    }
  }
  return bodies;
}

function propFromBodies(bodies, prop, vars) {
  let found = null;
  for (const body of bodies) {
    const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
    const match = body.match(re);
    if (match) found = resolveValue(match[1].trim(), vars);
  }
  return found;
}

const vars = { ...extractVars(baseCss), ...extractVars(tengenCss) };

function colorFor(selectorPart, prop, fallbackSelector) {
  const tengenBodies = ruleBodies(tengenCss, selectorPart);
  let value = propFromBodies(tengenBodies, prop, vars);
  if (!value && fallbackSelector) {
    value = propFromBodies(ruleBodies(baseCss, fallbackSelector), prop, vars);
  }
  if (!value) {
    value = propFromBodies(ruleBodies(baseCss, selectorPart), prop, vars);
  }
  const color = parseHex(value);
  return { value, color };
}

function firstGradientColor(value) {
  if (!value) return null;
  const colors = [...String(value).matchAll(/#([0-9a-fA-F]{3,8})\b|rgba?\([^)]+\)/g)].map((m) => parseHex(m[0]));
  return colors.filter(Boolean);
}

function requireColor(label, parsed) {
  if (!parsed.color) {
    fail(`${label}: no se pudo leer el color (${parsed.value || 'vacío'})`);
    return null;
  }
  return parsed.color;
}

const page = requireColor('página', colorFor('body.tengen', 'background'));
const panel = requireColor('panel', colorFor('.win98-window', 'background'));
const board = requireColor('tablero', colorFor('.game-board', 'background'));
const button = requireColor('botón', colorFor('body.tengen button', 'background', 'button'));
const titlebarDecl = colorFor('.win98-titlebar', 'background');
const titlebarColors = firstGradientColor(titlebarDecl.value) || (titlebarDecl.color ? [titlebarDecl.color] : []);
const titleText = requireColor('texto de título', colorFor('.win98-titlebar', 'color'));
const bodyText = requireColor('texto', colorFor('body.tengen', 'color'));
const accent = requireColor('acento', colorFor('.stat-card label', 'color'));
const logBg = requireColor('fondo de log', colorFor('.log-content', 'background'));
const logText = requireColor('texto de log', colorFor('.log-content', 'color'));
const placeholder = requireColor('placeholder', colorFor('.placeholder', 'color'));
const brokenLog = requireColor('log roto', colorFor('.log-entry.broken', 'color'));
const primaryBg = requireColor('botón primario', colorFor('.btn-primary', 'background'));
const primaryText = requireColor('texto botón primario', colorFor('.btn-primary', 'color'));
const secondaryBg = requireColor('botón secundario', colorFor('.btn-secondary', 'background'));
const secondaryText = requireColor('texto botón secundario', colorFor('.btn-secondary', 'color'));
const messageBg = requireColor('mensaje', colorFor('.game-message', 'background'));
const messageText = requireColor('texto de mensaje', colorFor('.game-message', 'color'));
const statusBg = requireColor('barra de estado', colorFor('.win98-statusbar', 'background'));
const statusText = requireColor('texto de estado', colorFor('.win98-statusbar', 'color'));
const settingsHeader = requireColor('encabezado IA', colorFor('.bot-settings-header', 'color'));

if (page && luminance(page) < 0.06) {
  fail(`página demasiado oscura: ${hexOf(page)} luminancia ${luminance(page).toFixed(4)} < 0.06`);
}
if (panel && luminance(panel) < 0.08) {
  fail(`panel demasiado oscuro: ${hexOf(panel)} luminancia ${luminance(panel).toFixed(4)} < 0.08`);
}
if (board && luminance(board) < 0.012) {
  fail(`tablero demasiado oscuro: ${hexOf(board)} luminancia ${luminance(board).toFixed(4)} < 0.012`);
}
if (button && luminance(button) < 0.03) {
  fail(`botón demasiado oscuro: ${hexOf(button)} luminancia ${luminance(button).toFixed(4)} < 0.03`);
}
if (titlebarColors.length) {
  const avg = titlebarColors.reduce((sum, c) => sum + luminance(c), 0) / titlebarColors.length;
  if (avg < 0.03) {
    fail(`barra de título demasiado oscura: luminancia media ${avg.toFixed(4)} < 0.03`);
  }
} else {
  fail('barra de título: no se pudieron leer los colores');
}

function requireSeparation(label, a, b, minContrast, minDelta) {
  if (!a || !b) return;
  const ratio = contrast(a, b);
  const delta = Math.abs(luminance(a) - luminance(b));
  if (ratio < minContrast && delta < minDelta) {
    fail(`${label}: contraste ${ratio.toFixed(2)} y delta ${delta.toFixed(4)} insuficientes (${hexOf(a)} vs ${hexOf(b)})`);
  }
}

requireSeparation('página vs panel', page, panel, 1.25, 0.03);
requireSeparation('panel vs tablero', panel, board, 1.8, 0.06);
requireSeparation('página vs tablero', page, board, 1.5, 0.04);
if (titlebarColors[0]) requireSeparation('título vs panel', titlebarColors[0], panel, 1.4, 0.04);
if (primaryBg) requireSeparation('botón primario vs panel', primaryBg, panel, 1.4, 0.08);

function requireText(label, fg, bg) {
  if (!fg || !bg) return;
  const ratio = contrast(fg, bg);
  if (ratio < 4.5) {
    fail(`${label}: contraste ${ratio.toFixed(2)} < 4.5 (${hexOf(fg)} sobre ${hexOf(bg)})`);
  }
}

requireText('texto sobre página', bodyText, page);
requireText('texto sobre panel', bodyText, panel);
requireText('acento sobre panel', accent, panel);
if (titlebarColors.length && titleText) {
  titlebarColors.forEach((bg, i) => requireText(`título sobre barra ${i + 1}`, titleText, bg));
}
requireText('log', logText, logBg);
requireText('placeholder', placeholder, logBg);
requireText('log roto', brokenLog, logBg);
requireText('botón primario', primaryText, primaryBg);
requireText('botón secundario', secondaryText, secondaryBg);
requireText('mensaje de juego', messageText, messageBg);
requireText('barra de estado', statusText, statusBg);
requireText('encabezado IA', settingsHeader, panel);

const gridDecl = colorFor('body.tengen .game-grid', 'background-image', '.game-grid');
const gridColor = parseHex(gridDecl.value);
if (!gridColor || !board) {
  fail('grilla: no se pudo leer el color de línea');
} else {
  const painted = composite(gridColor, board);
  const ratio = contrast(painted, board);
  if ((gridColor.a == null ? 1 : gridColor.a) < 0.16 && ratio < 1.25) {
    fail(`grilla poco visible: alpha ${gridColor.a} contraste ${ratio.toFixed(2)} sobre el tablero`);
  }
}

const ghostBodies = [...ruleBodies(baseCss, '.bot-ghost'), ...ruleBodies(tengenCss, '.bot-ghost')];
const ghostOpacityRaw = propFromBodies(ghostBodies, 'opacity', vars);
const ghostOpacity = ghostOpacityRaw ? Number(ghostOpacityRaw) : NaN;
if (!Number.isFinite(ghostOpacity) || ghostOpacity < 0.45) {
  fail(`ghost poco visible: opacity ${ghostOpacityRaw || 'ausente'} < 0.45`);
}

const boardBodies = ruleBodies(tengenCss, 'body.tengen .game-board');
const boardOutline = propFromBodies(boardBodies, 'outline', vars);
const boardBorder = propFromBodies(boardBodies, 'border', vars);
if (!boardOutline || !/solid/i.test(boardOutline)) {
  fail('el tablero debe conservar outline (fix de recorte de #236)');
}
if (boardBorder && !/^none\b/i.test(boardBorder)) {
  fail('el tablero no debe recuperar border: eso reabre el recorte de #236');
}

if (failures.length) {
  console.error('FALLO de paleta Tengen:');
  failures.forEach((item) => console.error(` - ${item}`));
  process.exit(1);
}

console.log('OK: paleta Tengen con superficies distinguibles y contraste WCAG AA.');
