  /// <reference path='../types/index.d.ts' />
import ForceGraphVR, { ForceGraphVRInstance } from "3d-force-graph-vr"
import SpriteText from "three-spritetext"
import { Object3D, Scene } from "three"
import IGraphData from "../../server/domain/IGraphData"
import { createGraphDataObject } from "../../server/lib/Utils"
import IGraphCallback from "../domain/IGraphCallback"
import { GraphLinkObject } from "../types/GraphLinkObject"
import { GraphNodeObject } from "../types/GraphNodeObject"
import GraphEvent from "./GraphEvent"
import Link from "./Link"
import Node from './Node'
import { createLinkLabel, getIcon3D, getScene, getSourceIDFroObj, getTargetIDFroObj } from "./Utils"
import GraphLoadedObserved from "./observers/GraphLoadedObserved"

/**
 * CONST
 */

const coolDownTicks                          : number                   = 5000,
      cooldownTime                           : number                   = 15000,
      d3AlphaMin                             : number                   = 0.001,
      eventTypeColors                        : Map<string, string>      = new Map([
                                                                                    ['user', 'green'],
                                                                                    ['service', 'red']
                                                                                  ]),
      linkAutoColorBy                        : string                   = 'val',
      initLoadSoundVol                       : number                   = 0.2,
      linkParticleSpeed                      : number                   = 0.01,
      linkParticleResolution                 : number                   = 100,
      linkParticleWidth                      : number                   = 4,
      linkOpacity                            : number                   = 0.3,
      linkWidth                              : number                   = 0.8,
      nodeAutoColorBy                        : string                   = 'group',
      nodeDefaultColor                       : number                   = 0x00ff00,
      nodeLabel                              : string                   = 'label',
      nodeValue                              : string                   = 'val',
      nodeRelationSize                       : number                   = 3,
      spriteTextColor                        : string                   = 'lightgray'

const endpointsKey = (sourceID: string | number | undefined, targetID: string | number | undefined): string =>
  String(sourceID) + '\u2192' + String(targetID)

/**
 * Graph
 *
 * @description Main class for handleing graph and interface with ForceGraph3D
 * @class
 */

export default class Graph {

  private _forceGraph                 : ForceGraphVRInstance

  private _links                      : Map<string, Link>             = new Map()

  private _linksByEndpoints           : Map<string, Link>             = new Map()

  private _linkLabel                  : SpriteText | undefined

  private _nodes                      : Map<string, Node>             = new Map()

  private _nodeIndexMap               : Map<number, string>           = new Map()

  private _nodeObjects                : Map<string, Object3D>         = new Map()

  private _onNodeHoverCB              : IGraphCallback | undefined

  private _onNodeOutCB                : IGraphCallback | undefined

  private _onNodeClickCB              : IGraphCallback | undefined

  /**
   * constructor
   *
   * @constructor
   * @param {HTMLElement} ele
   */

  constructor(ele: HTMLElement) {

    // setup properties
    this._forceGraph            = new ForceGraphVR(ele)

    // initalize instance
    this._init()
  }

  /**
   * ########################################################## GETTER / SETTER
   */

  /**
   * get scene
   * 
   * @returns {Scene}
   */

  get scene(): Scene {
    return getScene()
  }

  /**
   * size
   *
   * @type {number}
   */

  get size(): number {
    return this._forceGraph.graphData().nodes.length
  }

  /**
   * ########################################################## PRIVATE
   */

  /**
   * _init
   *
   * @private
   */

  private _init(): void {

    this._forceGraph
      .cooldownTicks(coolDownTicks)
      .cooldownTime(cooldownTime)
      .d3AlphaMin(d3AlphaMin)
      .nodeLabel(nodeLabel)
      .nodeVal(nodeValue)
      .nodeAutoColorBy(nodeAutoColorBy)
      .nodeRelSize(nodeRelationSize)
      .onNodeHover( (node: object | null, previousNode: object | null): void => {

        // Hover out
        if (previousNode!==null && this._onNodeOut) {
          const prevObj         = previousNode as GraphNodeObject 
          if (prevObj.__threeObj) {
            const prevNode      = this.getNodeByID( prevObj.__threeObj.name )
            if (prevNode) {
              this._onNodeOut( prevNode )
            }
          }
        }

        // Hover over
        if (node!==null && this._onNodeHover) {
          const nodeObj        = node as GraphNodeObject
          if (nodeObj.__threeObj) {
            const hoverNode    = this.getNodeByID(nodeObj.__threeObj.name)
            if (hoverNode) {
              this._onNodeHover( hoverNode )
            }
          }
        }

      })
      .onLinkHover((link: object | null): void => {
        this._showLinkLabel(link as GraphLinkObject | null)
      })
      .onNodeClick((node: object | null): void => {
        if (node !== null && this._onNodeClick) {
          const nodeObj = node as GraphNodeObject
          if (nodeObj.__threeObj) {
            const clickedNode = this.getNodeByID(nodeObj.__threeObj.name)
            if (clickedNode) {
              this._onNodeClick(clickedNode)
            }
          }
        }
      })
      .linkAutoColorBy(linkAutoColorBy)
      .linkOpacity(linkOpacity)
      .linkWidth(linkWidth)
      .linkDirectionalParticleSpeed(linkParticleSpeed)
      .linkDirectionalParticleResolution(linkParticleResolution)
      .linkDirectionalParticleColor((link: any) => {
        // console.log('linkDirectionalParticleColor() | link = ', link)
        const color: string | undefined = eventTypeColors.get(link.source?.type)
        return (color) ? color: ''
      })
      .linkDirectionalParticleWidth(linkParticleWidth)
      .nodeThreeObject((obj: object): any => {
        return this._nodeThreeObject(obj as GraphNodeObject)
      })
  }

  /**
   * _nodeThreeObject
   *
   * @private
   * @param {GraphNodeObject} node
   * @returns {Object3D}
   */

  private _nodeThreeObject(node: GraphNodeObject): Object3D {
    return getIcon3D(node.icon, node.val, node.color)
  }

  /**
   * _onGraphLoaded
   *
   * @private
   */

  private _onGraphLoaded(): void {

    // Get loaded graph data
    const { nodes, links }: GraphData = this._forceGraph.graphData() as GraphData

    if (nodes.length === 0) { return }

    this._nodeIndexMap.clear()

    // Loop over create EventGraph wrappers
    nodes.forEach( (node: NodeObject, index: number): void => {
      this._onNodeLoaded(node as GraphNodeObject, index)
    })

    // Loop over create EventGraph wrappers
    links.forEach( (link: LinkObject): void => {
      this._onLinkLoaded(link as GraphLinkObject)
    })

    // Add prev / next ref
    this._nodes.forEach( (node: Node): void => {

      // Get next and previous params from node index
      const prevIndex       : number                = (node.index > 0) ? node.index - 1 : this._nodes.size - 1
      const nextIndex       : number                = (node.index < this._nodes.size - 1) ? node.index + 1 : 0
      const prevNodeID      : string | undefined    = this._nodeIndexMap.get(prevIndex)
      const nextNodeID      : string | undefined    = this._nodeIndexMap.get(nextIndex)

      if (prevNodeID) {
        node.previous = this._nodes.get( prevNodeID ) 
      }

      if (nextNodeID) {
        node.next = this._nodes.get( nextNodeID ) 
      }
    })

    GraphLoadedObserved.send({isLoaded: true, nodeCount: this._nodes.size})
  }

  /**
   * _linkDataLoaded
   *
   * @private
   * @param {IGraphLink} linkData
   * @returns {EventsGraph}
   */

  private _onLinkLoaded(linkGraphObj: GraphLinkObject): Graph {

    const existing: Link | undefined = this._linksByEndpoints.get(endpointsKey(getSourceIDFroObj(linkGraphObj), getTargetIDFroObj(linkGraphObj)))

    if (existing && existing.getData() === linkGraphObj) { return this }

    const link = new Link( linkGraphObj ).addedToStage() as Link

    this._links.set(link.id.toString(), link)
    this._linksByEndpoints.set(endpointsKey(link.sourceID, link.targetID), link)

    return this
  }

  /**
   * _onGraphNodeLoaded
   *
   * @param {GraphNodeObject} nodeGraphObj
   * @returns {EventsGraph}
   */

  private _onNodeLoaded(nodeGraphObj: GraphNodeObject, index: number): Graph {

    const existing: Node | undefined = (nodeGraphObj.id !== undefined) ? this._nodes.get(nodeGraphObj.id.toString()) : undefined

    let node: Node

    if (existing && existing.object3D === nodeGraphObj.__threeObj) {
      node = existing
    } else {
      existing?.destroy()
      node = new Node( nodeGraphObj ).addedToStage() as Node
    }

    node.index = index

    this._nodeIndexMap.set(index, node.id.toString())

    this._nodes.set(node.id.toString(), node)

    if (node.object3D) {
      this._nodeObjects.set(node.id.toString(), node.object3D)
    }

    return this
  }

  /**
   * _onNodeHover
   *
   * @param {Node} node
   * @returns {Graph}
   */

  private _onNodeHover(node: Node): Graph {

    if (this._onNodeHoverCB) {
      this._onNodeHoverCB(node)
    }

    return this
  }

  /**
   * _onNodeOut
   *
   * @param {Node} node
   * @returns {Graph}
   */

  private _onNodeOut(node: Node): Graph {

    if (this._onNodeOutCB) {
      this._onNodeOutCB(node)
    }

    return this
  }

  /**
   * _onNodeClick
   *
   * @param {Node} node
   * @returns {Graph}
   */

  private _onNodeClick(node: Node): Graph {

    if (this._onNodeClickCB) {
      this._onNodeClickCB(node)
    }

    return this
  }
  // One label is reused: disposing the scene's only sprite frees the sprite shader, and recompiling it on the next hover stalls the frame.
  private _showLinkLabel(link: GraphLinkObject | null): void {

    const source = link?.source as GraphNodeObject | undefined,
          target = link?.target as GraphNodeObject | undefined

    if (!link?.label || typeof source !== 'object' || typeof target !== 'object') {
      if (this._linkLabel) { this._linkLabel.visible = false }
      return
    }

    if (!this._linkLabel) {
      this._linkLabel = createLinkLabel(link.label)
      this.scene.add(this._linkLabel)
    } else if (this._linkLabel.text !== link.label) {
      this._linkLabel.text = link.label
    }

    this._linkLabel.position.set(
      ((source.x || 0) + (target.x || 0)) / 2,
      ((source.y || 0) + (target.y || 0)) / 2,
      ((source.z || 0) + (target.z || 0)) / 2,
    )
    this._linkLabel.visible = true
  }

  /**
   * ########################################################## PUBLIC
   */

  clear(): Graph {

    this._showLinkLabel(null)
    this._nodes.forEach((node: Node) => {
      node.destroy()
    })
    this._nodes.clear()
    this._nodeIndexMap.clear()
    this._nodeObjects.clear()
    this._links.clear()
    this._linksByEndpoints.clear()
    this._forceGraph.graphData( createGraphDataObject() )
    this._forceGraph.refresh()

    return this
  }

  /**
   * sendEvent
   *
   * @param {GraphEvent} event
   * @returns {Graph}
   */

  sendEvent( event: GraphEvent ): Graph {

    if (event.link?.sourceID && event.link?.targetID) {
      this._forceGraph.emitParticle( event.link.getData() )
    }

    // Emit sound
    event.playSound()

    return this
  }

  /**
   * getLinkByNodeIDs
   * 
   * @param {string} sourceNodeID 
   * @param {string} targetNodeID
   * 
   * @returns {Link | undefined}
   */

  getLinkByNodeIDs(sourceNodeID: string, targetNodeID: string): Link | undefined {
    return this._linksByEndpoints.get(endpointsKey(sourceNodeID, targetNodeID))
  }

  /**
   * graphData
   *
   * @returns {GraphData}
   */

  graphData(): GraphData { return this._forceGraph.graphData() }

  /**
   * getNodeByID
   *
   * @param {string} id
   * @returns {Node | undefined}
   */

  getNodeByID(id: string | number): Node | undefined { return this._nodes.get( id.toString() ) }

  /**
   * load
   *
   * @param {IGraphData} data
   * @returns {Graph}
   */

  load(data: IGraphData): Graph {

    this._forceGraph.graphData(data)

    // Call graphloaded after delay because forcegraph changes graphdata source and target nodes from strings to objects
    setTimeout((): void => {
      this._onGraphLoaded()
    }, 5)

    return this
  }

  /**
   * onNodeHover
   *
   * @param {IGraphCallback} cb
   * @returns {Graph}
   */

  onNodeHover(cb: IGraphCallback): Graph { this._onNodeHoverCB = cb; return this }

  /**
   * onNodeOut
   *
   * @param {IGraphCallback} cb
   * @returns {Graph}
   */

  onNodeOut(cb: IGraphCallback): Graph { this._onNodeOutCB = cb; return this }

  /**
   * onNodeClick
   *
   * @param {IGraphCallback} cb
   * @returns {Graph}
   */

  onNodeClick(cb: IGraphCallback): Graph { this._onNodeClickCB = cb; return this }

  onEngineStop(cb: () => void): Graph { this._forceGraph.onEngineStop(cb); return this }
}