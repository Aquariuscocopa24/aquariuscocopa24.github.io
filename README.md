# NBA Winning Factor

**[See it live](https://coopercharchut.github.io/nba-winning-factor/)**

Built by Cooper Charchut using ESPN analytics.

A live dashboard that ranks every NBA player and team by how many wins their play is worth over a full season. Two models, fitted to 24 seasons of box scores, turn stats into wins and split each team's wins among its players.

![Every NBA team plotted on a court by wins added on offense and defense](preview.png)

## What it does

- **Beat the model:** visitors decide how much each stat should count, and the site scores their formula against the model on 689 real team seasons. A link shares any formula as a challenge.
- **Player rankings:** every player's Winning Factor, split into scoring, passing, rebounding and defense. Search by name, or filter by team and position.
- **Player pages:** where the wins come from, per-game stats, and every season since 2002-03.
- **Team pages:** what a team is good at, which players its wins come from, past teams that played the same way, and what-if sliders.
- **Matchup predictor:** win probability for any two teams and for the day's games, with injured players counted.
- **Live data:** stats and injuries load in the visitor's browser and refresh every five minutes while the page is open, so each game counts as soon as the feed has it. There is no server to run or pay for. If the feed is down, the site uses a saved copy and says so.

## The team model

Dean Oliver's Four Factors, each measured as a team's edge over its opponents:

| Factor | Formula | Worth, per one-point edge |
|---|---|---|
| Shooting (eFG%) | (FGM + 0.5 x 3PM) / FGA | 3.7 wins |
| Turnovers (TOV%) | TOV / (FGA + 0.44 x FTA + TOV) | 3.3 wins |
| Rebounding (ORB%) | ORB / (ORB + opponent DRB) | 1.0 wins |
| Free throws (FT rate) | FTM / FGA | 0.8 wins |

Win percentage minus .500 is regressed on the four edges with ordinary least squares, across 718 team-seasons from 2002-03 to 2025-26. The result, scaled to 82 games, is the team's Winning Factor.

## The player model

1. Each player's box score becomes rates per 100 possessions, compared with an average player.
2. A regression finds the weights: how well do players' rates last season predict how many games their teams win this season? It uses 689 team-seasons and blends 500 minutes of average play into every player's rates.
3. Each player gets the value of their minutes plus the value of their stats. What the box score misses is shared across the roster by minutes, so players always add up to their team's Winning Factor.

| One more per game | Wins over a season |
|---|---|
| Steal | +3.2 |
| Block | +2.6 |
| Point, on the same shots | +2.0 |
| Assist | +1.3 |
| Rebound | +0.5 |
| Turnover | -0.7 |
| Foul | -1.5 |

These weights describe the players who get the stats as well as the plays themselves. Steals score high partly because players who get them tend to defend well.

## Beat the model

A visitor's weights go through the same test as the model's. Each season is predicted from players' stats the season before, with the scale and baseline fitted on the other seasons. The score is how much of the model's improvement a formula captures: 0 is as good as using no stats, and 100 ties the model. The model can be beaten by a few points, because visitors can tune a formula to these same seasons.

## Results

- **Team model:** R² of 0.93 and an average miss of 2.6 wins per 82 games, testing each season on a model fitted without it.
- **Player model:** last season's player stats predict a team's wins with an average miss of 6.5, against 7.9 for the team's own last record. Each season is again tested on a model fitted without it. The test uses the minutes each player went on to play.
- **Matchups:** a logistic regression on the rating gap and home court, fitted on 2023-24 and 2024-25 and tested on the 1,231 games of 2025-26. It picked 70% of winners, and its probabilities were close to what happened.
- **Injuries:** on the 355 games played through December 10, 2026, removing the players who sat out raised correct picks from 70% to 72% and lowered log loss from 0.577 to 0.563.

## Limits

- The matchup and injury tests use ratings that include the games being predicted, so they overstate true pre-game accuracy. Picking the team with the better record scores 71% on the same 2025-26 games.
- A team's Winning Factor describes the current season. It is no better than the team's record at predicting the next one (both correlate at about 0.59).
- The box score can't show who guarded the ball or set the screens, so that credit is shared by minutes.
- ESPN gives one season total per player, so anyone who was traded is listed with their latest team for the whole season.
- Matchup odds leave out day-to-day players, rest and travel.

## Code

| File | Purpose |
|---|---|
| `js/model.js` | Team regression, validation, ratings and win probability, written without libraries |
| `about.html` | Why the site exists |
| `js/players.js` | Player rates, weights, validation, the split of team wins and the scoring for "Beat the model" |
| `js/live.js` | Reads and checks ESPN's live team, player, injury and schedule feeds |
| `js/app.js` | Charts and page behavior |
| `scripts/fetch-data.ps1` | Rebuilds the dataset |
| `data/` | Team and player season totals, game results and a saved copy of the current season |
| `tests.html` | Tests for the maths and the data; open it in a browser |
| `config.js` | Name and links, shown in the footer |

Open `index.html` to run it. There is nothing to install or build.

## Credits

Stats, schedules and injuries come from ESPN's public feeds, which are unofficial and may change. The Four Factors come from Dean Oliver's *Basketball on Paper*. Not affiliated with the NBA or ESPN.
