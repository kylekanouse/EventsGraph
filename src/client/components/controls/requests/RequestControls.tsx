import React from "react"
import { Grid, Typography, FormLabel, FormControl, Select, MenuItem, SelectChangeEvent } from "@mui/material"
import { ContextRequest, ManifestContext } from "../../../../contract"
import IControlProps from "../../../domain/IControlsProps"
import GeneratedRequestControls from './GeneratedRequestControls'
import { fetchManifests } from '../../../lib/manifests'
import FocusManager from '../../../lib/FocusManager'

interface IRequestControlsState {
  selected: string
  options: ContextOption[]
  prefill?: Record<string, unknown>
  formKey: number
}

interface IRequestControlsProps extends IControlProps {
  // A request made outside the menu, by an agent; the menu shows its context.
  selected?: ContextRequest
}

interface ContextOption {
  value: string
  text: string
  oracleId: string
  context: ManifestContext
}

const optionValue = (oracleId: string, contextId: string): string => `${oracleId}:${contextId}`

/**
 * RequestControls
 *
 * @description Lists every context the oracles' manifests offer, with a form generated from its parameter schema
 */

export default class RequestControls extends React.Component<IRequestControlsProps, IRequestControlsState> {

  constructor(props: IRequestControlsProps) {
    super(props)
    this.state = { selected: '', options: [], formKey: 0 }
  }

  componentDidMount(): void { void this._loadOptions() }

  componentDidUpdate(previous: IRequestControlsProps): void {
    if (this.props.selected && this.props.selected !== previous.selected) { void this._select(this.props.selected) }
  }

  // A context missing from the menu may belong to a source that came up after the manifests were read, so they are
  // read once more before giving up; then the menu shows no context rather than a wrong one.
  private async _select(request: ContextRequest): Promise<void> {
    const value = optionValue(request.collection, request.context)
    let options = this.state.options
    if (!options.some((option) => option.value === value)) {
      options = await this._loadOptions()
      if (request !== this.props.selected) { return }
    }
    const offered = options.some((option) => option.value === value)
    this.setState((state) => ({ selected: offered ? value : '', prefill: request.params, formKey: state.formKey + 1 }))
  }

  // Resolves with the options read, since the state holding them may not have updated yet.
  private _loadOptions(): Promise<ContextOption[]> {
    return fetchManifests().then((manifests) => {
      const options = manifests.flatMap((manifest) => manifest.contexts.map((context) => ({
        value: optionValue(manifest.oracle.id, context.id),
        text: `${manifest.oracle.label}: ${context.label}`,
        oracleId: manifest.oracle.id,
        context,
      })))
      this.setState({ options })
      return options
    }).catch((err) => {
      console.warn('RequestControls | could not read the oracle manifests', err)
      return this.state.options
    })
  }

  handleSelectChange = (e: SelectChangeEvent<string>): void => {
    this.setState({ selected: e.target.value, prefill: undefined })
    FocusManager.restoreSceneFocus()
  }

  handleControlsUpdate = (request: ContextRequest): void => {
    this.props.onControlsUpdate(request)
  }

  render() {
    return (
      <div className='control-btn-container'>
        <FormLabel>
          <Grid container className="segment padded centered" direction="column" alignItems="center">
            <Typography variant="h6">Request Graph</Typography>
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <Select displayEmpty value={this.state.selected} onChange={this.handleSelectChange} MenuProps={{ disableRestoreFocus: true }}>
                <MenuItem value="" disabled>Select Context ----</MenuItem>
                {this.state.options.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.text}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Grid>
        </FormLabel>
        {this.state.selected !== '' &&
        <Grid container className="segment padded centered" direction="column" alignItems="center">
          <Grid item>
          {this.state.options.filter((opt) => opt.value === this.state.selected).map((opt) => (
            <GeneratedRequestControls key={`${opt.value}:${this.state.formKey}`} oracleId={opt.oracleId} context={opt.context} params={this.state.prefill} onControlsUpdate={this.handleControlsUpdate}></GeneratedRequestControls>
          ))}
          </Grid>
        </Grid>
        }
      </div>
    )
  }
}
