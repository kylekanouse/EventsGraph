import React from "react"
import { OpenFeedRequest } from "../../../contract"
import IHUDProps from "../../domain/IHUDProps"
import RequestControls from './requests/RequestControls'
import Button from '../form/EGCircularButton'
import RoomControls from './room/RoomControls'
import BottomDrawer from './BottomDrawer'
import InteractionModeManager from '../../lib/InteractionModeManager'
import StatusBar from '../hud/StatusBar'
import Toasts from '../hud/Toasts'
import { typing } from '../hud/hudKeys'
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
   * @param {OpenFeedRequest} resp
   */

  onRequestControlsUpdate = (resp: OpenFeedRequest): void => {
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
    if (event.code === 'Backquote' && !typing()) {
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
        {this.props.viewer && <div className='hud-status'><StatusBar viewer={this.props.viewer} /></div>}
        <div className={'hud-sidebar-panel ' + (this.state.requestControlsVisible ? 'open' : 'closed')}>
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
          </div>
        </div>
        <BottomDrawer></BottomDrawer>
        {this.props.viewer && <Toasts viewer={this.props.viewer} />}
      </div>
    )
  }
}