import React, { useState } from 'react'
import { ManifestContext } from '../../../../contract'
import IControlProps from '../../../domain/IControlsProps'
import FocusManager from '../../../lib/FocusManager'
import { constants } from '../../../constants'
import { FormValues, checkForm, formValues } from '../../../viewmodel/intentForm'
import ParamsForm from '../ParamsForm'

interface GeneratedRequestControlsProps extends IControlProps {
  oracleId: string
  context: ManifestContext
  // Values to start from instead of the schema's defaults, such as the params of a request an agent made.
  params?: Record<string, unknown>
}

/**
 * GeneratedRequestControls
 *
 * @description A request form built from a context's parameter schema in its oracle's manifest
 */

const GeneratedRequestControls = ({ oracleId, context, params, onControlsUpdate }: GeneratedRequestControlsProps) => {

  const [values, setValues] = useState<FormValues>(() => formValues(context.params, params))
  const [problem, setProblem] = useState<string | undefined>()

  const submit = (): void => {
    const checked = checkForm(context.params, values)
    if (!checked.ok) { setProblem(checked.reason); return }
    setProblem(undefined)
    onControlsUpdate({ oracle: oracleId, context: context.id, params: checked.params })
    FocusManager.restoreSceneFocus()
  }

  return (
    <ParamsForm schema={context.params} values={values} problem={problem} submitLabel={constants.CONTROLS_SUBMIT_BUTTON_TEXT}
      onChange={(name, value) => setValues({ ...values, [name]: value })} onSubmit={submit} />
  )
}

export default GeneratedRequestControls
