import { useState, useEffect } from 'react'
import ActiveNodesObserved from '../../lib/observers/ActiveNodesObserved'
import { ActiveNodes } from '../../types/ActiveNodes'

/**
 * CONST
 */

/**
 * useActiveNodes
 *
 * @returns 
 */

const useActiveNodes: () => ActiveNodes = (): ActiveNodes => {

  const [activeNodes, setActiveNodes] = useState( ActiveNodesObserved.activeNodes )

  /**
   * handleUpdate
   *
   * @param {ActiveNodes} message
   */

  const handleUpdate: (message: ActiveNodes) => void = (message: ActiveNodes): void => {
    setActiveNodes( message )
  }

  /**
   * Effect
   */

  useEffect( () => {
    ActiveNodesObserved.onUpdate( handleUpdate )
    return (): void => {
      ActiveNodesObserved.removeOnUpdate( handleUpdate )
    }
  }, [])

  return activeNodes
}

/**
 * Export
 */

export default useActiveNodes