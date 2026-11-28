import React from 'react'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import { constants } from '../../../../../server/constants'
import IControlProps from '../../../../domain/IControlsProps'
import FocusManager from '../../../../lib/FocusManager'

const collectionID        : string = constants.BASICNETWORK_COLLECTION_ID
const context             : string = constants.BASICNETWORK_LIVE_CONTEXT_ID
const submitButtonText    : string = constants.CONTROLS_SUBMIT_BUTTON_TEXT

export const ControlsID: string = collectionID + constants.SEP + context

/**
 * RequestBasicNetworkLiveControls
 *
 * @description Opens the basic network's contract v2 feed: deltas that add, update and remove, with an encoding profile
 */

export default class RequestBasicNetworkLiveControls extends React.Component<IControlProps, {}> {

  constructor(props: any) {
    super(props)
    this.handleClicked = this.handleClicked.bind(this)
  }

  handleClicked(): void {
    this.props.onControlsUpdate({ collection: collectionID, context, isStream: true, params: {}, contractVersion: '2' })
    FocusManager.restoreSceneFocus()
  }

  render() {
    return (
      <Box>
        <Button variant="contained" onClick={this.handleClicked}>{submitButtonText}</Button>
      </Box>
    )
  }
}
