import React from "react"
import { Box, Stack, Typography, FormControl, Select, MenuItem, ListSubheader, SelectChangeEvent } from "@mui/material"
import { FeaturedEntry, OpenFeedRequest, ManifestContext } from "../../../../contract"
import IControlProps from "../../../domain/IControlsProps"
import GeneratedRequestControls from './GeneratedRequestControls'
import { ContractMismatch, fetchManifests } from '../../../lib/manifests'
import { fetchFeatured } from '../../../lib/featured'
import FocusManager from '../../../lib/FocusManager'

interface IRequestControlsState {
  selected: string
  options: ContextOption[]
  prefill?: Record<string, unknown>
  formKey: number
  // Contexts the server highlights, shown above the full list.
  featured: FeaturedEntry[]
  // Why no context can be offered, when the server cannot serve this viewer.
  problem?: string
}

interface IRequestControlsProps extends IControlProps {
  // A request made outside the menu, by an agent; the menu shows its context.
  selected?: OpenFeedRequest
}

interface ContextOption {
  value: string
  text: string
  oracleId: string
  context: ManifestContext
}

const optionValue = (oracleId: string, contextId: string): string => `${oracleId}:${contextId}`

// No oracle id starts with '#', so a featured entry's value never equals a context's.
const FEATURED = '#featured:'

/**
 * RequestControls
 *
 * @description Lists every context the oracles' manifests offer, with a form generated from its parameter schema.
 *              The contexts the server features come first, each choosing its context with its params filled in.
 */

export default class RequestControls extends React.Component<IRequestControlsProps, IRequestControlsState> {

  constructor(props: IRequestControlsProps) {
    super(props)
    this.state = { selected: '', options: [], formKey: 0, featured: [] }
  }

  componentDidMount(): void {
    void this._loadOptions()
    void fetchFeatured().then((featured) => this.setState({ featured }))
  }

  componentDidUpdate(previous: IRequestControlsProps): void {
    if (this.props.selected && this.props.selected !== previous.selected) { void this._select(this.props.selected) }
  }

  // A context missing from the menu may belong to a source that came up after the manifests were read, so they are
  // read once more before giving up; then the menu shows no context rather than a wrong one.
  private async _select(request: OpenFeedRequest): Promise<void> {
    const value = optionValue(request.oracle, request.context)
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
      this.setState({ options, problem: undefined })
      return options
    }).catch((err) => {
      console.warn('RequestControls | could not read the oracle manifests', err)
      if (err instanceof ContractMismatch) { this.setState({ problem: err.message }) }
      return this.state.options
    })
  }

  // Only entries whose context the menu lists, so a featured entry never selects nothing.
  private _featured(): Array<{ entry: FeaturedEntry, option: ContextOption, index: number }> {
    return this.state.featured.flatMap((entry, index) => {
      const option = this.state.options.find((candidate) => candidate.value === optionValue(entry.oracle, entry.context))
      return option ? [{ entry, option, index }] : []
    })
  }

  handleSelectChange = (e: SelectChangeEvent<string>): void => {
    const value = e.target.value
    const entry = value.startsWith(FEATURED) ? this.state.featured[Number(value.slice(FEATURED.length))] : undefined
    if (entry) {
      this.setState((state) => ({ selected: optionValue(entry.oracle, entry.context), prefill: entry.params, formKey: state.formKey + 1 }))
    } else {
      this.setState({ selected: value, prefill: undefined })
    }
    FocusManager.restoreSceneFocus()
  }

  handleControlsUpdate = (request: OpenFeedRequest): void => {
    this.props.onControlsUpdate(request)
  }

  render() {
    const featured = this._featured()
    return (
      <div className='control-btn-container'>
        <Box>
          <Stack>
            <Typography variant="h6" sx={{ mb: 1 }}>Request graph</Typography>
            <FormControl size="small" fullWidth>
              <Select displayEmpty value={this.state.selected} onChange={this.handleSelectChange} MenuProps={{ disableRestoreFocus: true }}>
                <MenuItem value="" disabled>Select Context ----</MenuItem>
                {featured.length > 0 && <ListSubheader>Featured</ListSubheader>}
                {featured.map(({ entry, option, index }) => (
                  <MenuItem key={`${FEATURED}${index}`} value={`${FEATURED}${index}`}>{entry.label ?? option.text}</MenuItem>
                ))}
                {featured.length > 0 && <ListSubheader>All contexts</ListSubheader>}
                {this.state.options.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.text}</MenuItem>
                ))}
              </Select>
            </FormControl>
            {this.state.problem && <Typography variant="body2" role="alert" sx={{ color: 'error.main', mt: 1 }}>{this.state.problem}</Typography>}
          </Stack>
        </Box>
        {this.state.selected !== '' &&
        <Stack>
          <Box>
          {this.state.options.filter((opt) => opt.value === this.state.selected).map((opt) => (
            <GeneratedRequestControls key={`${opt.value}:${this.state.formKey}`} oracleId={opt.oracleId} context={opt.context} params={this.state.prefill} onControlsUpdate={this.handleControlsUpdate}></GeneratedRequestControls>
          ))}
          </Box>
        </Stack>
        }
      </div>
    )
  }
}
