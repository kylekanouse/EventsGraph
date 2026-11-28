import { Camera, Mesh, MeshBasicMaterial, Object3D, Scene, SphereGeometry, Sprite, SpriteMaterial, TextureLoader, Group, Material, MeshPhongMaterial, DoubleSide, DodecahedronGeometry, Sphere, BufferGeometry, PlaneGeometry } from "three"
import SpriteText from "three-spritetext"
import { constants } from "../../server/constants"
import { normalize } from "../../server/lib/Utils"
import TWEEN, { Tween } from "./tween/tween"
import { createOcean, Ocean } from "@uboot/uboot"


const defaultColor        : number = 0x00ff00,
      activeColor         : number = 0xff6600,
      ocean               : Ocean = createOcean(),
      nodeGeometries      : Map<number, SphereGeometry>       = new Map(),
      nodeMaterials       : Map<string, MeshBasicMaterial>    = new Map(),
      iconMaterials       : Map<string, MeshBasicMaterial>    = new Map(),
      activeMaterials     : WeakMap<Material, Material>       = new WeakMap(),
      dimmedMaterials     : WeakMap<Material, Material>       = new WeakMap(),
      dimmedOpacity       : number = 0.2

let iconGeometry          : PlaneGeometry | undefined

/**
 * debounce
 *
 * @param {Function} fn
 * @param ms 
 * @returns 
 */

export const debounce = (fn: Function, ms = 300): Function => {

  let timeoutId: ReturnType<typeof setTimeout>
  let isActive = false

  return function (this: any, ...args: any[]) {
    if (isActive) { return }
    clearTimeout(timeoutId)
    fn.apply(this, args)
    isActive = true
    timeoutId = setTimeout(() => isActive = false, ms)
  }
}

/**
 * createLinkLabel
 *
 * @param {string} label
 * @returns {SpriteText}
 */

export const createLinkLabel = (label: string): SpriteText => {

  const sprite            = new SpriteText(label)
  sprite.color            = constants.LINK_TEXT_COLOR
  sprite.textHeight       = constants.LINK_TEXT_HEIGHT

  return sprite
}

/**
 * createDefaultNodeObject3D
 *
 * @param {number | undefined} value
 * @param {string | undefined} color
 * @returns {Object3D}
 */

export const createDefaultNodeObject3D = (value?: number, color?: string): Object3D => {

  const radius  : number = (value!==undefined) ? normalize( Math.max(value, 0.8), 20, 0 ) * 5 : 10,
        sizeKey : number = Math.round(radius * 100) / 100,
        colorKey: string = color || ''

  let geometry = nodeGeometries.get(sizeKey)
  if (!geometry) {
    geometry = new SphereGeometry(sizeKey, 20, 20)
    nodeGeometries.set(sizeKey, geometry)
  }

  let material = nodeMaterials.get(colorKey)
  if (!material) {
    material = new MeshBasicMaterial({ wireframe: false, color: color || defaultColor })
    nodeMaterials.set(colorKey, material)
  }

  return new Mesh(geometry, material)
}

/**
 * createImageObject3D
 *
 * @param {string} url
 * @returns {Object3D}
 */

export const createImageObject3D = (url: string): Object3D => {

  let material = iconMaterials.get(url)
  if (!material) {
    material = new MeshBasicMaterial({ map: new TextureLoader().load(url), transparent: true, side: DoubleSide })
    iconMaterials.set(url, material)
  }

  if (!iconGeometry) {
    iconGeometry = new PlaneGeometry(12, 12)
  }

  return new Mesh(iconGeometry, material)
}

// Materials are shared between nodes; highlight with a per-material clone so one node's highlight never recolours the others.
export const getActiveMaterial = (material: Material): Material => {

  let active = activeMaterials.get(material)

  if (!active) {
    active = material.clone()
    const color = (active as MeshBasicMaterial).color
    if (color) {
      color.setHex(activeColor)
    }
    activeMaterials.set(material, active)
  }

  return active
}

export const getDimmedMaterial = (material: Material): Material => {

  let dimmed = dimmedMaterials.get(material)

  if (!dimmed) {
    dimmed = material.clone()
    dimmed.transparent = true
    dimmed.opacity = dimmedOpacity
    dimmedMaterials.set(material, dimmed)
  }

  return dimmed
}

/**
 * createMaterial
 *
 * @returns {MeshPhongMaterial}
 */

export const createMaterial = (): MeshPhongMaterial => {

  const material      = new MeshPhongMaterial({
                                                side: DoubleSide,
                                              }),
        hue           = Math.random(),
        saturation    = 1,
        luminance     = .5

  material.color.setHSL(hue, saturation, luminance)

  return material
}

/**
 * createHoverObject
 *
 * @returns {Object3D}
 */

export const createHoverObject = (): Object3D => {

  const dodeca      : DodecahedronGeometry  = new DodecahedronGeometry(3.6),
        mesh        : Mesh                  = new Mesh(dodeca, createMaterial()),
        obj         : Object3D              = new Object3D()

  // Compute bounding for height
  dodeca.computeBoundingSphere()

  // Set hover height for reference
  //hoverHeight = (dodeca.boundingSphere?.radius) ? dodeca.boundingSphere.radius * 2 : 0
  obj.userData['height'] = (dodeca.boundingSphere?.radius) ? dodeca.boundingSphere.radius * 2 : 0

  obj.add(mesh)

  return obj
}

// export function trackOriginalOpacities(mesh) {
    
//   var opacities = [], 
//       materials = mesh.material.materials ? mesh.material.materials : [mesh.material];
//   for (var i = 0; i < materials.length; i++) {        
//        materials[i].transparent = true;
//        opacities.push(materials[i].opacity);
//   }
//   mesh.userData.originalOpacities = opacities;
// }

export const fadeMesh = (mesh: Mesh | Mesh[], direction: any, options?: any) => {
  options = options || {};

  // var originals = []
  // set and check 
  var current = { percentage : direction == "in" ? 1 : 0 },
  // this check is used to work with Mesh and Mesh[] with both normal and multi materials.
  mats = Array.isArray(mesh) ? 
           [...mesh.map((m: Mesh): Material[] => {
             return [...(Array.isArray(m.material) ? m.material as Material[] : [m.material as Material] as Material[])]
           })]: Array.isArray(mesh.material) ? mesh.material as Material[] : [mesh.material as Material],

  //  originals = mesh.userData.originalOpacities,
   originals = Array.isArray(mesh) ?
                [...mesh.map((m: Mesh): number[] => {
                  return m.userData.originalOpacities
                })] : mesh.userData.originalOpacities,
   easing = options.easing || TWEEN.Easing.Linear.None,
   duration = options.duration || 2000;
  // check to make sure originals exist
  if( !originals ) {
       console.error("Fade error: originalOpacities not defined, use trackOriginalOpacities");
        return;
  }
  // tween opacity back to originals
  var tweenOpacity = new Tween(current)
      .to({ percentage: direction == "in" ? 0 : 1 }, duration)
      .easing(easing)
      .onUpdate((): void => {
           for (var i = 0; i < mats.length; i++) {
              // mats[i].opacity = originals[i] * current.percentage;
           }
       })
       .onComplete((): void => {
            if(options.callback){
                 options.callback();
            }
       });
  tweenOpacity.start();
  return tweenOpacity;
}


/**
 * getScene
 *
 * @description Get the THREE.Scene object
 * @returns {Scene}
 */

export const getScene = (): Scene => {
  const ele = <any> document.getElementsByTagName("A-SCENE")[0]
  return (AFRAME && AFRAME.scenes.length) ? AFRAME.scenes[0].object3D : ele.object3D
}

/**
 * _getBoundingSphere
 *
 * @private
 * @returns {Sphere | null}
 */

export const getBoundingSphere = (geometry: BufferGeometry): Sphere | null => {

  if(geometry.boundingSphere === null ) {
    geometry.computeBoundingSphere()
  }

  return geometry.boundingSphere
}

/**
 * getCamera
 *
 * @description Get the camera object associated to the current THREE.Scene object
 * @returns {Camera}
 */

export const getCamera = (): Camera => {
  const ele = <any> document.getElementsByTagName("A-SCENE")[0]
  return (AFRAME && AFRAME.scenes.length) ? AFRAME.scenes[0].camera : ele.camera
}

/**
 * getCameraGroup
 *
 * @returns {Group}
 */

export const getCameraGroup = (): Group => {
  const ele = <any> document.getElementsByTagName("a-entity")[0]
  return ele.object3D
}

/**
 * getCursor
 *
 * @returns {Object3D}
 */

export const getCursor = (): any => {
  const ele = <any> document.querySelector('a-cursor')

  return ele
}

/**
 * getOcean
 *
 * @description used to get a singelton object for whole application to have single reference for Ocean used for messeging and shared state
 * @returns {Ocean}
 */

export const getOcean = (): Ocean => { return ocean }

/**
 * getIcon3D
 *
 * @param iconUrl 
 */

export const getIcon3D = (iconUrl?: string, value?: number, color?: string): Object3D => {
  return (iconUrl) ? createImageObject3D(iconUrl) : createDefaultNodeObject3D(value, color)
}
