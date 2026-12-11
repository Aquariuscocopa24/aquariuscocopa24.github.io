# NBA Winning Factor

**[See it live](https://coopercharchut.github.io/nba-winning-factor/)**

A live dashboard that ranks all 30 NBA teams by the stats that win games. It turns each team's shooting, turnovers, rebounding and free throws into expected wins over 82 games, using a regression fitted to 24 seasons.

![Every NBA team plotted on a court by wins added on offense and defense](preview.png)

## What it does

- **Court chart and rankings:** wins each team gains or loses from each factor, on offense and defense, against a league-average team.
- **Team pages:** a breakdown of eight parts with league ranks, every season since 2002-03, the most similar past teams, and what-if sliders.
- **Matchup predictor:** win probability for any two teams, plus the day's games.
- **Live data:** stats load in the visitor's browser and refresh every five minutes while the page is open, so each game counts as soon as the feed has it. There is no server to run or pay for. If the feed is down, the site uses a saved copy and says so.

## The model

Dean Oliver's Four Factors, each measured as a team's edge over its opponents:

| Factor | Formula | Worth, per one-point edge |
|---|---|---|
| Shooting (eFG%) | (FGM + 0.5 x 3PM) / FGA | 3.7 wins |
| Turnovers (TOV%) | TOV / (FGA + 0.44 x FTA + TOV) | 3.3 wins |
| Rebounding (ORB%) | ORB / (ORB + opponent DRB) | 1.0 wins |
| Free throws (FT rate) | FTM / FGA | 0.8 wins |

Win percentage minus .500 is regressed on the four edges with ordinary least squares, across 718 team-seasons from 2002-03 to 2025-26.

**Results**

- Leave-one-season-out validation: R² of 0.93 and an average miss of 2.6 wins per 82 games.
- Matchup model (logistic regression on the rating gap and home court): fitted on 2023-24 and 2024-25, tested on 1,231 games from 2025-26. It picked 70% of winners, and its probabilities were close to what happened.

**Limits**

- The 70% uses full-season ratings, so it overstates true pre-game accuracy. Picking the team with the better record scores 71% on the same games.
- It describes the current season. It is no better than a team's record at predicting the next one (both correlate at about 0.59).
- It rates teams, not players, and knows nothing about injuries, rest or trades.

## Code

| File | Purpose |
|---|---|
| `js/model.js` | Regression, validation, team ratings and win probability, written without libraries |
| `js/live.js` | Reads and checks the live feed |
| `js/app.js` | Charts and page behavior |
| `scripts/fetch-data.ps1` | Rebuilds the dataset |
| `data/` | Team-season totals, game results and a saved copy of the current season |
| `tests.html` | Tests for the maths and the data; open it in a browser |
| `config.js` | Your name and links, shown in the footer |

Open `index.html` to run it. There is nothing to install or build.

## Credits

Stats come from ESPN's public feed, which is unofficial and may change. The Four Factors come from Dean Oliver's *Basketball on Paper*. Not affiliated with the NBA or ESPN.
