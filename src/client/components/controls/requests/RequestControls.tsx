import React from "react"
import { Box, Stack, Typography, FormControl, InputLabel, Select, MenuItem, SelectChangeEvent } from "@mui/material"
import { FeaturedEntry, OpenFeedRequest, ManifestContext } from "../../../../contract"
import IControlProps from "../../../domain/IControlsProps"
import GeneratedRequestControls from './GeneratedRequestControls'
import { ContractMismatch, fetchManifests, startupManifests } from '../../../lib/manifests'
import { fetchFeatured } from '../../../lib/featured'
import FocusManager from '../../../lib/FocusManager'

interface IRequestControlsState {
  selected: string
  source: string
  featuredIndex?: number
  options: ContextOption[]
  prefill?: Record<string, unknown>
  formKey: number
  // Contexts the server highlights, offered as their own source ahead of the oracles.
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
  oracleId: string
  oracleLabel: string
  context: ManifestContext
}

const optionValue = (oracleId: string, contextId: string): string => `${oracleId}:${contextId}`

// No oracle id starts with '#', so neither value can equal an oracle's or a context's.
const FEATURED_SOURCE = '#featured'
const FEATURED = '#featured:'

const MENU_PROPS = { disableRestoreFocus: true, slotProps: { paper: { sx: { maxHeight: '50vh' } } } }

/**
 * RequestControls
 *
 * @description Offers every context the oracles' manifests list in two steps, a source and then one of its contexts,
 *              with a form generated from the context's parameter schema. The contexts the server features come first,
 *              as their own source, each choosing its context with its params filled in.
 */

export default class RequestControls extends React.Component<IRequestControlsProps, IRequestControlsState> {

  constructor(props: IRequestControlsProps) {
    super(props)
    this.state = { selected: '', source: '', options: [], formKey: 0, featured: [] }
  }

  private _startup: Promise<ContextOption[]> | undefined

  componentDidMount(): void {
    this._startup = this._loadOptions(true)
    if (this.props.selected) { void this._select(this.props.selected) }
    void fetchFeatured().then((featured) => this.setState({ featured }))
  }

  componentDidUpdate(previous: IRequestControlsProps): void {
    if (this.props.selected && this.props.selected !== previous.selected) { void this._select(this.props.selected) }
  }

  // A context missing from the menu may belong to a source that came up after the manifests were read, so they are
  // read once more before giving up; then the menu shows no context rather than a wrong one.
  private async _select(request: OpenFeedRequest): Promise<void> {
    const value = optionValue(request.oracle, request.context)
    let options = this.state.options.length || !this._startup ? this.state.options : await this._startup
    if (request !== this.props.selected) { return }
    if (!options.some((option) => option.value === value)) {
      options = await this._loadOptions()
      if (request !== this.props.selected) { return }
    }
    const offered = options.some((option) => option.value === value)
    this.setState((state) => ({
      selected: offered ? value : '', source: offered ? request.oracle : '', featuredIndex: undefined,
      prefill: request.params, formKey: state.formKey + 1,
    }))
  }

  // Resolves with the options read, since the state holding them may not have updated yet.
  private _loadOptions(startup: boolean = false): Promise<ContextOption[]> {
    return (startup ? startupManifests() : fetchManifests()).then((manifests) => {
      const options = manifests.flatMap((manifest) => manifest.contexts.map((context) => ({
        value: optionValue(manifest.oracle.id, context.id),
        oracleId: manifest.oracle.id,
        oracleLabel: manifest.oracle.label,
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

  private _sources(): Array<{ id: string, label: string }> {
    const labels = new Map<string, string>()
    this.state.options.forEach((option) => { if (!labels.has(option.oracleId)) { labels.set(option.oracleId, option.oracleLabel) } })
    return Array.from(labels, ([id, label]) => ({ id, label }))
  }

  // Before any choice the featured group is shown, so what the server highlights is one click away.
  private _shownSource(featuredCount: number): string {
    if (this.state.source !== '') { return this.state.source }
    return this.state.selected === '' && featuredCount > 0 ? FEATURED_SOURCE : ''
  }

  // A source with one context has nothing to choose between, so choosing the source chooses it.
  handleSourceChange = (e: SelectChangeEvent<string>): void => {
    const source = e.target.value
    const contexts = source === FEATURED_SOURCE ? [] : this.state.options.filter((option) => option.oracleId === source)
    const only = contexts.length === 1 ? contexts[0].value : ''
    this.setState((state) => ({ source, selected: only, featuredIndex: undefined, prefill: undefined, formKey: state.formKey + 1 }))
    FocusManager.restoreSceneFocus()
  }

  handleContextChange = (e: SelectChangeEvent<string>): void => {
    const value = e.target.value
    const index = value.startsWith(FEATURED) ? Number(value.slice(FEATURED.length)) : undefined
    const entry = index === undefined ? undefined : this.state.featured[index]
    if (entry) {
      this.setState((state) => ({ source: FEATURED_SOURCE, selected: optionValue(entry.oracle, entry.context), featuredIndex: index, prefill: entry.params, formKey: state.formKey + 1 }))
    } else {
      this.setState({ selected: value, featuredIndex: undefined, prefill: undefined })
    }
    FocusManager.restoreSceneFocus()
  }

  handleControlsUpdate = (request: OpenFeedRequest): void => {
    this.props.onControlsUpdate(request)
  }

  private _contextMenu(source: string, featured: ReturnType<RequestControls['_featured']>): { value: string, items: React.ReactNode[] } {
    if (source === FEATURED_SOURCE) {
      const index = this.state.featuredIndex
      const chosen = index !== undefined && featured.some((item) => item.index === index)
      return {
        value: chosen ? `${FEATURED}${index}` : '',
        items: featured.map(({ entry, option, index }) => (
          <MenuItem key={`${FEATURED}${index}`} value={`${FEATURED}${index}`}>{entry.label ?? `${option.oracleLabel}: ${option.context.label}`}</MenuItem>
        )),
      }
    }
    const contexts = this.state.options.filter((option) => option.oracleId === source)
    return {
      value: contexts.some((option) => option.value === this.state.selected) ? this.state.selected : '',
      items: contexts.map((option) => <MenuItem key={option.value} value={option.value}>{option.context.label}</MenuItem>),
    }
  }

  render() {
    const featured = this._featured()
    const source = this._shownSource(featured.length)
    const contextMenu = this._contextMenu(source, featured)
    return (
      <div className='control-btn-container'>
        <Box>
          <Stack spacing={1.5}>
            <Typography variant="h6">Request graph</Typography>
            <FormControl size="small" fullWidth>
              <InputLabel id="request-source-label" shrink>Source</InputLabel>
              <Select labelId="request-source-label" label="Source" notched displayEmpty value={source} onChange={this.handleSourceChange} MenuProps={MENU_PROPS}>
                <MenuItem value="" disabled>Select source ----</MenuItem>
                {featured.length > 0 && <MenuItem value={FEATURED_SOURCE}>Featured</MenuItem>}
                {this._sources().map(({ id, label }) => <MenuItem key={id} value={id}>{label}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size="small" fullWidth disabled={source === ''}>
              <InputLabel id="request-context-label" shrink>Context</InputLabel>
              <Select labelId="request-context-label" label="Context" notched displayEmpty value={contextMenu.value} onChange={this.handleContextChange} MenuProps={MENU_PROPS}>
                <MenuItem value="" disabled>Select context ----</MenuItem>
                {contextMenu.items}
              </Select>
            </FormControl>
            {this.state.problem && <Typography variant="body2" role="alert" sx={{ color: 'error.main' }}>{this.state.problem}</Typography>}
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
