import React from "react"
import { ContextRequest as IEventsGraphCollectionContextRequest } from "../../../contract"
import IHUDProps from "../../domain/IHUDProps"
import RequestControls from './requests/RequestControls'
import Button from '../form/EGCircularButton'
import ActiveNodesDisplay from './displays/ActiveNodesDisplay'
import RoomControls from './room/RoomControls'
import BottomDrawer from './BottomDrawer'
import FocusManager from '../../lib/FocusManager'
import InteractionModeManager from '../../lib/InteractionModeManager'
/**
 * requestTogglerBtnIcon
 *
 * @description Semantic icon ID to be used for requests toggler button
 * @constant
 */

const requestTogglerBtnIcon: string = 'plus'

/**
 * IHUDState
 *
 * @description Interface for request controls state object
 * @interface
 */

interface IHUDState {
  requestControlsVisible: boolean
}

/**
 * HUD
 *
 * @class
 * @extends {React.Component}
 */

export default class HUD extends React.Component<IHUDProps, IHUDState> {

  /**
   * constructor
   *
   * @param {any} props 
   */

  constructor(props: any) {

    super(props)

    this.state             = {requestControlsVisible: true}

    this.onKeyUp           = this.onKeyUp.bind(this)
  }

  /**
   * onRequestControlUpdate
   *
   * @param {IEventsGraphCollectionContextRequest} resp
   */

  onRequestControlsUpdate = (resp: IEventsGraphCollectionContextRequest): void => {
    this.props.onRequestControlsUpdate(resp)
  }

  /**
   * toggleSideBar
   */

  toggleSideBar = (event?: React.MouseEvent<HTMLButtonElement>): void => {
    const willBeVisible = !this.state.requestControlsVisible
    this.setState({requestControlsVisible: willBeVisible})

    if (willBeVisible) {
      InteractionModeManager.enterHudMode()
    } else {
      InteractionModeManager.enterSceneFocus()
    }
  }

  onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Backquote') {
      this.toggleSideBar()
    }
  }

  componentDidMount(){
    document.addEventListener("keydown", this.onKeyUp, false)
  }

  componentWillUnmount(){
    document.removeEventListener("keydown", this.onKeyUp, false)
  }

  /**
   * render
   *
   * @returns
   */

   render() {
    return (
      <div id='hud'>
        <div className='hud-sidebar-panel'>
          <div className='toggle-btn'>
            <Button onClick={this.toggleSideBar} icon={requestTogglerBtnIcon} toggleState={this.state.requestControlsVisible}></Button>
          </div>
          <div 
            className={this.state.requestControlsVisible 
            ? "display-window open"
            : "display-window closed"}
          >
            <RequestControls onControlsUpdate={this.onRequestControlsUpdate} selected={this.props.selectedRequest}></RequestControls>
            {this.props.room && <RoomControls room={this.props.room} />}
            <ActiveNodesDisplay />
          </div>
        </div>
        <BottomDrawer></BottomDrawer>
      </div>
    )
  }
}