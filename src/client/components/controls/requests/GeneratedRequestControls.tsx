import React, { useState } from 'react'
import { Box, Button, FormControl, FormControlLabel, FormHelperText, InputLabel, MenuItem, Select, Switch, TextField } from '@mui/material'
import { ManifestContext, ParamProperty, checkParams } from '../../../../contract'
import IControlProps from '../../../domain/IControlsProps'
import FocusManager from '../../../lib/FocusManager'
import { constants } from '../../../../server/constants'

interface GeneratedRequestControlsProps extends IControlProps {
  oracleId: string
  context: ManifestContext
  // Values to start from instead of the schema's defaults, such as the params of a request an agent made.
  params?: Record<string, unknown>
}

type Values = Record<string, unknown>

const initialValues = (context: ManifestContext, params: Values = {}): Values =>
  Object.fromEntries(Object.entries(context.params.properties).map(([name, property]) => [
    name, params[name] ?? property.default ?? (property.type === 'boolean' ? false : property.type === 'array' ? [] : ''),
  ]))

// Form inputs hold text; numbers and lists are turned back into the types the schema names before checking.
const toParams = (context: ManifestContext, values: Values): Values =>
  Object.fromEntries(Object.entries(context.params.properties).map(([name, property]) => {
    const value = values[name]
    if ((property.type === 'number' || property.type === 'integer') && typeof value === 'string') {
      return [name, value.trim() === '' ? undefined : Number(value)]
    }
    if (property.type === 'array' && typeof value === 'string') {
      return [name, value.split(',').map((item) => item.trim()).filter(Boolean)]
    }
    return [name, value]
  }))

const Field = ({ name, property, value, onChange }: { name: string, property: ParamProperty, value: unknown, onChange: (value: unknown) => void }) => {

  const label = property.title || name

  if (property.type === 'boolean') {
    return <FormControlLabel control={<Switch checked={value === true} onChange={(e) => onChange(e.target.checked)} />} label={label} />
  }

  const options = property.type === 'array' ? property.items?.enum : property.enum

  if (options) {
    const multiple = property.type === 'array'
    return (
      <FormControl size="small" fullWidth>
        <InputLabel>{label}</InputLabel>
        <Select label={label} multiple={multiple} value={(value as any) ?? (multiple ? [] : '')} onChange={(e) => onChange(e.target.value)} MenuProps={{ disableRestoreFocus: true }}>
          {options.map((option) => <MenuItem key={String(option)} value={option}>{String(option)}</MenuItem>)}
        </Select>
        {property.description && <FormHelperText>{property.description}</FormHelperText>}
      </FormControl>
    )
  }

  const numeric = property.type === 'number' || property.type === 'integer'

  return (
    <TextField
      size="small"
      fullWidth
      label={label}
      type={numeric ? 'number' : 'text'}
      value={Array.isArray(value) ? value.join(', ') : String(value ?? '')}
      helperText={property.description || (property.type === 'array' ? 'Separate values with commas' : undefined)}
      inputProps={numeric ? { min: property.minimum, max: property.maximum, step: property.type === 'integer' ? 1 : 'any' } : { maxLength: property.maxLength }}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

/**
 * GeneratedRequestControls
 *
 * @description A request form built from a context's parameter schema in its oracle's manifest
 */

const GeneratedRequestControls = ({ oracleId, context, params, onControlsUpdate }: GeneratedRequestControlsProps) => {

  const [values, setValues] = useState<Values>(() => initialValues(context, params))
  const [error, setError] = useState<string | undefined>()

  const submit = (): void => {
    const checked = checkParams(context.params, toParams(context, values))
    if (!checked.ok) { setError(checked.reason); return }
    setError(undefined)
    onControlsUpdate({ collection: oracleId, context: context.id, isStream: context.streamable, params: checked.params, contractVersion: '2' })
    FocusManager.restoreSceneFocus()
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 220 }}>
      {Object.entries(context.params.properties).map(([name, property]) => (
        <Field key={name} name={name} property={property} value={values[name]} onChange={(value) => setValues({ ...values, [name]: value })} />
      ))}
      {error && <FormHelperText error>{error}</FormHelperText>}
      <Button variant="contained" onClick={submit}>{constants.CONTROLS_SUBMIT_BUTTON_TEXT}</Button>
    </Box>
  )
}

export default GeneratedRequestControls
