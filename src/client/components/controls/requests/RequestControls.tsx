import React from "react"
import { Box, Grid, Typography, FormLabel, FormControl, Select, MenuItem, SelectChangeEvent } from "@mui/material"
import { ContextRequest as IEventsGraphCollectionContextRequest } from "../../../../contract"
import IControlProps from "../../../domain/IControlsProps"
import RequestTweetFilterStreamControls, { ControlsID as RequestTweetFilterStreamControlsID  } from "./twitter/RequestTweetFilterStreamControls"
import RequestTweetSearchControls, { ControlsID as RequestTweetSearchControlsID } from './twitter/RequestTweetSearchControls'
import RequestTwitterUserControls, { ControlsID as RequestTwitterUserControlsID} from './twitter/RequestTwitterUserControls'
import RequestTweetsLookupControls, { ControlsID as RequestTweetsLookupControlsID} from './twitter/RequestTweetsLookupControls'
import RequestBasicNetworkOperations, { ControlsID as RequestBasicNetworkOperationsControlsID } from './basicnetwork/RequestBasicNetworkOperations'
import GeneratedRequestControls from './GeneratedRequestControls'
import { ManifestContext } from '../../../../contract'
import { fetchManifests } from '../../../lib/manifests'
import { constants } from '../../../../server/constants'
import RequestDummyData, { ControlsID as RequestDummyDataBasicControlsID } from './dummydata/RequestDummyData'
import FocusManager from '../../../lib/FocusManager'

/**
 * RequestControlsState
 *
 * @description Interface for request controls state object
 * @interface
 */

interface IRequestControlsState {
  controlType: string
  generated: GeneratedOption[]
  prefill?: Record<string, unknown>
  formKey: number
}

interface IRequestControlsProps extends IControlProps {
  // A request made outside the menu, by an agent; the menu shows its context.
  selected?: IEventsGraphCollectionContextRequest
}

interface GeneratedOption {
  value: string
  text: string
  oracleId: string
  context: ManifestContext
}

const GENERATED_PREFIX: string = 'generated:'

/**
 * controlOptions
 */

const controlOptions = [
  { value: RequestDummyDataBasicControlsID, text: 'Dummy Data Basic' },
  { value: RequestBasicNetworkOperationsControlsID, text: 'BasicNetwork Operations' },
  { value: RequestTweetFilterStreamControlsID, text: 'Twitter Filtered Stream' },
  { value: RequestTweetSearchControlsID, text: 'Twitter Search Tweets' },
  { value: RequestTweetsLookupControlsID, text: 'Twitter Tweets Lookup' },
  { value: RequestTwitterUserControlsID, text: 'Twitter User Lookup' },
]

/**
 * RequestControls
 *
 * @extends {React.Component}
 */

export default class RequestControls extends React.Component<IRequestControlsProps, IRequestControlsState> {

  /**
   * constructor
   *
   * @param {any} props 
   */

  constructor(props: any) {

    super(props)

    this.state                      = {controlType: '', generated: [], formKey: 0}
    this.handleSelectChange         = this.handleSelectChange.bind(this)
    this.handleControlsUpdate       = this.handleControlsUpdate.bind(this)
  }

  // Contexts that speak contract v2 and have no hand-written form get one generated from their manifest.
  componentDidMount(): void { void this._loadGenerated() }

  componentDidUpdate(previous: IRequestControlsProps): void {
    if (this.props.selected && this.props.selected !== previous.selected) { void this._select(this.props.selected) }
  }

  private _valueFor(request: IEventsGraphCollectionContextRequest, generatedOptions: GeneratedOption[] = this.state.generated): string | undefined {
    const handwritten = request.collection + constants.SEP + request.context
    if (controlOptions.some((option) => option.value === handwritten)) { return handwritten }
    const generated = `${GENERATED_PREFIX}${request.collection}:${request.context}`
    return generatedOptions.some((option) => option.value === generated) ? generated : undefined
  }

  // A context missing from the menu may belong to a source that came up after the manifests were read, so they are
  // read once more before giving up; then the menu shows no context rather than a wrong one.
  private async _select(request: IEventsGraphCollectionContextRequest): Promise<void> {
    let value = this._valueFor(request)
    if (value === undefined) {
      const generated = await this._loadGenerated()
      if (request !== this.props.selected) { return }
      value = this._valueFor(request, generated)
    }
    this.setState((state) => ({ controlType: value ?? '', prefill: request.params, formKey: state.formKey + 1 }))
  }

  // Resolves with the options read, since the state holding them may not have updated yet.
  private _loadGenerated(): Promise<GeneratedOption[]> {
    const handwritten = new Set(controlOptions.map((option) => option.value))
    return fetchManifests().then((manifests) => {
      const generated = manifests.flatMap((manifest) => manifest.contexts
        .filter((context) => context.contractVersion === '2' && !handwritten.has(manifest.oracle.id + constants.SEP + context.id))
        .map((context) => ({
          value: `${GENERATED_PREFIX}${manifest.oracle.id}:${context.id}`,
          text: `${manifest.oracle.label}: ${context.label}`,
          oracleId: manifest.oracle.id,
          context,
        })))
      this.setState({ generated })
      return generated
    }).catch((err) => {
      console.warn('RequestControls | could not read the oracle manifests', err)
      return this.state.generated
    })
  }

  /**
   * handleSelectChange
   *
   * @param {SelectChangeEvent} e
   * @returns {void}
   */

  handleSelectChange = (e: SelectChangeEvent<string>): void => {
    this.setState({ controlType: e.target.value, prefill: undefined })
    FocusManager.restoreSceneFocus()
  }

  /**
   * handleControlUpdate
   *
   * @param {IEventsGraphCollectionContextRequest} resp
   */

  handleControlsUpdate = (resp: IEventsGraphCollectionContextRequest): void => {
    this.props.onControlsUpdate(resp)
  }

  /**
   * render
   *
   * @returns
   */

  render() {
    return (
      <div className='control-btn-container'>
        <FormLabel>
          <Grid container className="segment padded centered" direction="column" alignItems="center">
            <Typography variant="h6">Request Graph</Typography>
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <Select displayEmpty value={this.state.controlType} onChange={this.handleSelectChange} MenuProps={{ disableRestoreFocus: true }}>
                <MenuItem value="" disabled>Select Context ----</MenuItem>
                {controlOptions.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.text}</MenuItem>
                ))}
                {this.state.generated.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.text}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
        </FormLabel>
        {this.state.controlType !== '' && 
        <Grid container className="segment padded centered" direction="column" alignItems="center">
          <Grid item>
          {this.state.controlType === RequestDummyDataBasicControlsID &&
            <RequestDummyData onControlsUpdate={this.handleControlsUpdate}></RequestDummyData> 
          }
          {this.state.controlType === RequestBasicNetworkOperationsControlsID &&
            <RequestBasicNetworkOperations onControlsUpdate={this.handleControlsUpdate}></RequestBasicNetworkOperations> 
          }
          {this.state.generated.filter((opt) => opt.value === this.state.controlType).map((opt) => (
            <GeneratedRequestControls key={`${opt.value}:${this.state.formKey}`} oracleId={opt.oracleId} context={opt.context} params={this.state.prefill} onControlsUpdate={this.handleControlsUpdate}></GeneratedRequestControls>
          ))}
          {this.state.controlType === RequestTweetSearchControlsID &&
            <RequestTweetSearchControls onControlsUpdate={this.handleControlsUpdate}></RequestTweetSearchControls>
          }
          {this.state.controlType === RequestTweetFilterStreamControlsID &&
            <RequestTweetFilterStreamControls onControlsUpdate={this.handleControlsUpdate}></RequestTweetFilterStreamControls>
          }
          {this.state.controlType === RequestTwitterUserControlsID &&
            <RequestTwitterUserControls onControlsUpdate={this.handleControlsUpdate}></RequestTwitterUserControls>
          }
          {this.state.controlType === RequestTweetsLookupControlsID &&
            <RequestTweetsLookupControls onControlsUpdate={this.handleControlsUpdate}></RequestTweetsLookupControls>
          }
          </Grid>
        </Grid>
        }
      </div>
    )
  }
}
