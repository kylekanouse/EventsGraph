import * as React from 'react'
import io from "socket.io-client"
import EventsGraph from './EventsGraph'

const socket = io(__WS_SERVICE_URL__)

const App = (): React.ReactElement => <EventsGraph socket={socket} />

export default App
