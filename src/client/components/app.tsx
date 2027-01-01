import * as React from 'react'
import { connect } from '../lib/server'
import EventsGraph from './EventsGraph'

const socket = connect()

const App = (): React.ReactElement => <EventsGraph socket={socket} />

export default App
