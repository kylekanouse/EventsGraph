import React from 'react'
import { Box, Button, FormControl, FormControlLabel, FormHelperText, InputLabel, MenuItem, Select, Switch, TextField } from '@mui/material'
import { ParamProperty, ParamsSchema } from '../../../contract'
import { FormValues } from '../../viewmodel/intentForm'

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
      slotProps={{ htmlInput: numeric ? { min: property.minimum, max: property.maximum, step: property.type === 'integer' ? 1 : 'any' } : { maxLength: property.maxLength } }}
      onChange={(e) => onChange(e.target.value)}
    />
  )
}

interface ParamsFormProps {
  schema: ParamsSchema
  values: FormValues
  onChange: (name: string, value: unknown) => void
  onSubmit: () => void
  submitLabel: string
  problem?: string
  busy?: boolean
  onCancel?: () => void
}

/**
 * ParamsForm
 *
 * @description A form built from a parameter schema: one field per parameter, the reason the last values were
 *              refused, and a submit button. The values and the check belong to whoever renders it.
 */

const ParamsForm = ({ schema, values, onChange, onSubmit, submitLabel, problem, busy, onCancel }: ParamsFormProps) => (
  <Box component="form" noValidate sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, width: '100%' }} onSubmit={(e) => { e.preventDefault(); onSubmit() }}>
    {Object.entries(schema.properties).map(([name, property]) => (
      <Field key={name} name={name} property={property} value={values[name]} onChange={(value) => onChange(name, value)} />
    ))}
    {problem && <FormHelperText error role="alert">{problem}</FormHelperText>}
    <Box sx={{ display: 'flex', gap: 1 }}>
      <Button type="submit" variant="contained" disabled={busy}>{submitLabel}</Button>
      {onCancel && <Button onClick={onCancel} disabled={busy}>Cancel</Button>}
    </Box>
  </Box>
)

export default ParamsForm
