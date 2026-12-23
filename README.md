# Mystery Signing

One host picks a Premier League player. Teams race on their own phones, asking yes or no questions, to work out who he is.

## Try it on your own Wi-Fi

1. Install Node.js (version 18 or newer) from https://nodejs.org
2. Open a terminal in this folder and run `node server.js`
3. Open the address it prints. Phones on the same Wi-Fi use the second address.

There is nothing else to install.

## Put it online

These steps use Render, which has a free plan. You need a GitHub account.

1. On GitHub, create a new repository. Choose "uploading an existing file" and drag in everything in this folder, including the `public` folder.
2. On https://render.com, sign in with GitHub, then create a new Web Service from that repository.
3. Use these settings: runtime Node, build command `npm install`, start command `npm start`, instance type Free.
4. When it finishes, Render gives you a web address. Send that to your friends.

On the free plan the site sleeps after 15 minutes without visitors, and the next visit takes about a minute to wake it. The app keeps itself awake while a game is open. Games live in memory, so a restart or a new upload ends any game in progress. Run only one instance.

## Scoring

Each round, every team starts at 100 points.

- Each yes or no answer: minus 5
- "Can't say" from the host: free
- Each wrong guess: minus 15 and a 10-second wait
- Solving it 1st, 2nd or 3rd: plus 50, 30 or 15
- A correct guess is always worth at least 10, plus any bonus

Change any of these at the top of `game.js`.

## Players

`players.json` holds the player list. Current squads are as of mid-November 2026, so later transfers are missing. The host can add any missing player by name.

Data from 2016 on comes from https://github.com/vaastav/Fantasy-Premier-League (MIT licence). Players from before 2016 were compiled by hand, so check a detail if it matters.

This is a fan-made game and is not connected to the Premier League or any club.
