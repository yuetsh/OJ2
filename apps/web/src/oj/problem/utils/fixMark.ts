import { diffFix } from '@oj2/contract'
import { Facet, RangeSet, StateField, type EditorState } from '@codemirror/state'
import { EditorView, gutter, GutterMarker } from '@codemirror/view'

/**
 * 改错题：在行号旁标出和原始代码比改过的行（竖条），删掉的地方标一个小三角
 * （设计 docs/specs/2026-12-15-fix-problem-design.md 5.3）。比法和提交接口复核的是同一个
 * 函数（契约 diffFix），学生看到标了几行，就是算了几行。
 *
 * 原始代码走 facet：ProblemEditor 换题、换语言时只换 facet 的值（编辑器的扩展隔间重配），
 * 标记跟着重算；不是改错题时值是 null，这一栏什么都不画、也不占宽度。
 */
export interface FixBase {
  original: string
  language: string
}

export const fixBaseFacet = Facet.define<FixBase | null, FixBase | null>({
  combine: (values) => values[0] ?? null,
})

class ChangedMarker extends GutterMarker {
  elementClass = 'cm-fix-changed'
}

class DeletedMarker extends GutterMarker {
  /** 删在这一行前面（上沿画三角），还是删在最后一行后面（下沿画三角） */
  constructor(readonly after: boolean) {
    super()
  }
  override eq(other: DeletedMarker) {
    return other.after === this.after
  }
  override toDOM() {
    const el = document.createElement('span')
    el.className = this.after ? 'cm-fix-deleted after' : 'cm-fix-deleted'
    el.title = '这里删掉了原来的代码'
    return el
  }
}

const changedMarker = new ChangedMarker()
const deletedBefore = new DeletedMarker(false)
const deletedAfter = new DeletedMarker(true)

function buildMarkers(state: EditorState): RangeSet<GutterMarker> {
  const base = state.facet(fixBaseFacet)
  if (!base) return RangeSet.empty
  const diff = diffFix(base.original, state.doc.toString(), base.language)
  const lines = state.doc.lines
  const marks: { pos: number; marker: GutterMarker }[] = []
  for (const at of diff.changedLines) {
    if (at < lines) marks.push({ pos: state.doc.line(at + 1).from, marker: changedMarker })
  }
  for (const at of diff.deletedBefore) {
    if (at < lines) marks.push({ pos: state.doc.line(at + 1).from, marker: deletedBefore })
    else marks.push({ pos: state.doc.line(lines).from, marker: deletedAfter })
  }
  marks.sort((a, b) => a.pos - b.pos)
  return RangeSet.of(
    marks.map((mark) => mark.marker.range(mark.pos)),
    true,
  )
}

const markerField = StateField.define<RangeSet<GutterMarker>>({
  create: buildMarkers,
  update(markers, tr) {
    if (tr.docChanged || tr.startState.facet(fixBaseFacet) !== tr.state.facet(fixBaseFacet)) return buildMarkers(tr.state)
    return markers
  },
})

const fixGutter = gutter({
  class: 'cm-fix-gutter',
  markers: (view) => view.state.field(markerField),
})

const theme = EditorView.baseTheme({
  '.cm-fix-gutter .cm-gutterElement': { width: '4px', padding: '0', position: 'relative' },
  // 和挑战那条紫线、错误的淡红底都不撞：用主题里的信息蓝
  '.cm-fix-gutter .cm-fix-changed': { backgroundColor: '#2080f0' },
  '.cm-fix-deleted': {
    position: 'absolute',
    left: '0',
    top: '-4px',
    width: '0',
    height: '0',
    borderTop: '4px solid transparent',
    borderBottom: '4px solid transparent',
    borderLeft: '6px solid #d03050',
    zIndex: '1',
  },
  '.cm-fix-deleted.after': { top: 'auto', bottom: '-4px' },
})

export const fixMarkExtensions = [markerField, fixGutter, theme]
