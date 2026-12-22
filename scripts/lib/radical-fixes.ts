// KanjiVG marks some look-alike shapes as variants of a different character.
// Those links are wrong for teaching, so they are corrected after the raw parse.
import type { Kanji, Radical, TreeNode } from '../../src/data/types.ts'

const DROP_RADICAL_ORIG = new Set(['儿', '⺍', '戌', '王'])

/** Kanji whose 王 is the character 王, not the jade radical 玉. */
const KING_NOT_JADE = new Set(['主', '住', '注', '駐', '望'])

/** 月 here is the flesh radical 肉. */
const FLESH_MOON = new Set(['有', '育', '骨', '湖'])

/** 月 here is the boat radical 舟, written as 月 in the modern form. */
const BOAT_MOON = new Set(['前', '朝', '服', '勝'])

function walk(node: TreeNode, kanji: string) {
  if (node.el === '儿' && node.orig === '八') delete node.orig
  if (node.el === '⺍' && node.orig === 'つ') delete node.orig
  if (node.el === '戌' && node.orig === '戍') delete node.orig
  if (node.el === '王' && node.orig === '玉' && KING_NOT_JADE.has(kanji)) delete node.orig
  if (node.el === '月' && FLESH_MOON.has(kanji)) node.orig = '肉'
  if (node.el === '月' && BOAT_MOON.has(kanji)) node.orig = '舟'
  for (const child of node.c) walk(child, kanji)
}

export function applyRadicalFixes(kanji: Kanji[], radicals: Radical[]) {
  for (const k of kanji) {
    walk(k.tree, k.ch)
    for (const p of k.parts) {
      if (p.el === '儿' && p.orig === '八') delete p.orig
      if (p.el === '⺍' && p.orig === 'つ') delete p.orig
      if (p.el === '戌' && p.orig === '戍') delete p.orig
      if (p.el === '王' && p.orig === '玉' && KING_NOT_JADE.has(k.ch)) delete p.orig
      if (p.el === '月' && FLESH_MOON.has(k.ch)) p.orig = '肉'
      if (p.el === '月' && BOAT_MOON.has(k.ch)) p.orig = '舟'
    }
  }
  for (const r of radicals) {
    if (r.orig && DROP_RADICAL_ORIG.has(r.ch)) delete r.orig
  }
}
