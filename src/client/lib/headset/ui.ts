import { Color } from 'three'
import ThreeMeshUI from 'three-mesh-ui'
import FontJSON from '../../assets/fonts/Roboto-msdf.json'
import FontImage from '../../assets/fonts/Roboto-msdf.png'
import VRControlButton from '../VRControlButton'
import EntityOnStageObserved from '../observers/EntityOnStageObserved'
import { EntityAddedToStageMessage } from '../../types/EntityAddedToStageMessage'

// Sizes are in metres. The world size three-mesh-ui gives a fontSize has not been measured on a headset yet.
export const FONT = { family: FontJSON as unknown as string, texture: FontImage }

export const PANEL_BG = new Color(0x15171c)
export const TEXT = new Color(0xe6edf3)
export const MUTED = new Color(0xb1bac4)

const idle = { offset: 0.002, backgroundColor: new Color(0x21262d), backgroundOpacity: 1, fontColor: TEXT }
const hovered = { offset: 0.004, backgroundColor: new Color(0x30363d), backgroundOpacity: 1, fontColor: new Color(0xffffff) }
const selected = { offset: 0.001, backgroundColor: new Color(0x1f6feb), backgroundOpacity: 1, fontColor: new Color(0xffffff) }

export interface PanelButton {
  block: any
  text: any
  entity: VRControlButton
  setLabel(label: string): void
}

// A three-mesh-ui block the pointer can hover and the trigger can choose. setState fires onSet only on a change of
// state, so holding the trigger chooses once.
export const button = (id: string, label: string, width: number, height: number, onChoose: () => void, fontSize: number = 0.022): PanelButton => {
  // The package's typings lack setupState and set, which its runtime has.
  const block: any = new ThreeMeshUI.Block({ width, height, justifyContent: 'center', alignItems: 'start', textAlign: 'left', padding: 0.008, margin: 0.003, borderRadius: 0.008, fontSize, ...idle })
  const text: any = new ThreeMeshUI.Text({ content: glyphSafe(label) })
  block.add(text)
  block.setupState({ state: 'idle', attributes: idle })
  block.setupState({ state: 'hovered', attributes: hovered })
  block.setupState({ state: 'selected', attributes: selected, onSet: onChoose })
  return { block, text, entity: new VRControlButton(block, id), setLabel: (content: string) => text.set({ content: glyphSafe(content) }) }
}

// The pointer only picks UI that is on stage; the scene's clear takes everything off, so panels register on show.
export const onStage = (buttons: PanelButton[], on: boolean): void => {
  buttons.forEach(({ entity }) => EntityOnStageObserved.send({ action: on ? 'added' : 'removed', entity } as EntityAddedToStageMessage))
}

const GLYPHS = new Set<string>(((FontJSON as unknown as { chars?: Array<{ char: string }> }).chars || []).map((c) => c.char))

// This font has no < > ^ or backtick; three-mesh-ui lays out whitespace itself.
const SUBSTITUTES: Record<string, string> = { '→': '-', '←': '-', '…': '...', '·': '-', '‹': '(', '›': ')', '<': '(', '>': ')', '^': '', '`': "'", '—': '-', '–': '-', '’': "'", '‘': "'", '“': '"', '”': '"' }

// The MSDF font has a fixed character set and three-mesh-ui fails on a missing glyph, so text from any source is
// reduced to characters the font has.
export const glyphSafe = (text: string): string => GLYPHS.size === 0 ? text : [...text]
  .map((c) => /\s/.test(c) || GLYPHS.has(c) ? c : SUBSTITUTES[c] ?? '?')
  .join('')

export const clip = (text: string, max: number): string => glyphSafe(text.length > max ? text.slice(0, max - 3) + '...' : text)
