# Sketch Clash

A lightweight multiplayer drawing and guessing game built with Node.js, Express, and Socket.IO.

## Features

- Join with just a nickname and room name
- Rooms are created automatically and stored in server memory
- Realtime drawing sync for everyone in the room
- Drawer gets 3 random word choices each round
- Players submit guesses in a live chat panel
- First correct guess wins the round and becomes the next drawer

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Start the server:

   ```bash
   npm start
   ```

3. Open [http://localhost:3000](http://localhost:3000)

## Notes

- No database is used.
- All room/game data lives in server memory.
- Restarting the server clears all active rooms.
