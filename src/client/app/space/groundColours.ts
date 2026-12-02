import type { CompleteView } from '../../../contract'

const ROLE = /^ground\.[a-z]+$/

/**
 * groundColours
 *
 * @description A view's foundation and layer colours with each ground role resolved to the theme's value. A view
 *              names a role, such as `ground.band`, so its reference geometry looks the same as every other view's
 *              under any theme; a colour value is kept as given, and a role the theme lacks is dropped.
 */

export const groundColours = <V extends CompleteView>(view: V, colour: (role: string) => string | undefined): V => {
  const resolve = <S extends { color?: string }>(style: S | undefined): S | undefined => {
    if (!style?.color || !ROLE.test(style.color)) { return style }
    const value = colour(style.color)
    const rest = Object.fromEntries(Object.entries(style).filter(([key]) => key !== 'color'))
    return (value ? { ...rest, color: value } : rest) as S
  }
  return {
    ...view,
    ...(view.foundation ? { foundation: view.foundation.map((entry) => ({ ...entry, ...(entry.style ? { style: resolve(entry.style) } : {}) })) } : {}),
    ...(view.layers ? { layers: view.layers.map((layer) => ({ ...layer, ...(layer.style ? { style: resolve(layer.style) } : {}) })) } : {}),
  }
}
