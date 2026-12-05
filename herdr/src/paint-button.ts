import { div } from 'gpui-kit'
import type { Element } from 'gpui-kit'
import { h_flex } from 'gpui-base'
import type { Block, Button, RowBlock } from './blocks'
import { lineColor } from './paint-space'
import { BUTTON_H, CONTROL_GAP, EDGE, INSET } from './paint-theme'
import type { Paint } from './paint-theme'
import { TIMED_W, timeLeftEl } from './paint-timer'

/**
 * A button takes the look of its emphasis: `primary` filled, `normal` outlined, `quiet` a label with no side padding,
 * so a quiet button that starts a line puts its label where the text above it starts. A button whose press is out keeps its size, loses
 * its fill and border, and is the quietest thing in its row. A timed button's time left stays drawn and pauses while
 * its press is out. A hidden button keeps its place and draws nothing. A button of a block that is leaving draws but
 * takes no clicks, so the block keeps its height as it fades. A button that takes no clicks shows no hover or pressed
 * change.
 */
export function buttonEl(b: Button, p: Paint, isInert = false): Element {
  const { t } = p
  const isPill = b.emphasis !== 'quiet'
  const timed = b.timed
  const left = p.timeLeft.get(b.id)
  const base = h_flex()
    .id(`button ${b.id}`)
    .flex_none()
    .h(BUTTON_H)
    .items_center()
    .justify_center()
    .accessibility_label(b.label)
    .when(timed !== undefined, e =>
      e
        .relative()
        .w(TIMED_W)
        .rounded(BUTTON_H / 2),
    )
    .when(left !== undefined, e => (left && timed ? e.child(timeLeftEl(b.id, left, timed, p.now, t)) : e))
    .child(b.label)
  const shaped =
    isPill && timed === undefined
      ? base
          .px(INSET)
          .rounded(BUTTON_H / 2)
          .border_1()
      : base
  if (b.isHidden) return shaped.invisible().disabled(true)
  if (b.isOut) return shaped.border_color(CLEAR).text_color(t.muted).opacity(0.5).disabled(true)
  const styled =
    b.emphasis === 'primary'
      ? shaped.border_color(t.solid).bg(t.solid).text_color(t.solid_foreground)
      : b.emphasis === 'normal'
        ? shaped.border_color(t.input).text_color(t.foreground)
        : shaped.text_color(t.muted)
  if (isInert) return styled
  const live =
    b.emphasis === 'primary'
      ? styled.hover(s => s.opacity(0.85)).active(s => s.opacity(0.7))
      : b.emphasis === 'normal'
        ? styled.hover(s => s.bg(t.hover)).active(s => s.bg(t.selected))
        : styled.hover(s => s.text_color(t.foreground)).active(s => s.text_color(t.foreground).opacity(0.7))

  return live.on_click((e, cx) => {
    cx.stop_propagation()
    p.press(b, cx, e.modifiers.alt)
  })
}

const CLEAR = '#00000000'

export const buttonsEl = (buttons: Button[], p: Paint, indent: number, isInert = false): Element =>
  h_flex()
    .flex_wrap()
    .items_center()
    .gap(CONTROL_GAP)
    .pt(CONTROL_GAP)
    .pl(indent)
    .children(buttons.map(b => buttonEl(b, p, isInert)))

/**
 * The bar pinned under the list, under a rule: the open row's footer actions, Reply, Explain, Discuss, Dismiss or
 * Discard and Send answers, as `footerActions` lists them. Their keys press them as a click does. It draws only while a
 * row is open and takes no field's place, so the list is that much shorter then.
 */
export function footerEl(blocks: Block[], p: Paint): Element {
  const footer = blocks.find((b): b is RowBlock => b.kind === 'row' && b.isSelected)?.footer ?? []

  return footer.length === 0
    ? div()
    : buttonsEl(footer, p, EDGE).flex_none().pr(EDGE).pb(CONTROL_GAP).border_t_1().border_color(lineColor(p.t))
}
