# Builds the data files the site ships with:
#   data/history.js   every completed team-season since 2002-03 (the model's training set)
#   data/snapshot.js  the current season, used when the live feed can't be reached
#   data/games.js     final scores that calibrate the matchup predictor
#   data/players.js   player-seasons since 2002-03, for the player model's test and career charts
#
# Run from the project folder:  powershell -ExecutionPolicy Bypass -File scripts\fetch-data.ps1
# Once a season ends, raise -LastComplete by one to add it to the training set.
param([int]$FirstSeason = 2003, [int]$LastComplete = 2026)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'
New-Item -ItemType Directory -Force $dataDir | Out-Null

function Get-Json([string]$Url) {
  for ($try = 1; $try -le 4; $try++) {
    try {
      $r = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 45
      return ($r.Content | ConvertFrom-Json)
    } catch {
      if ($try -eq 4) { throw }
      Start-Sleep -Seconds (2 * $try)
    }
  }
}

# Returns one compact row per team:
# season,id,abbr,conf,w,l,gp, then own and opponent pts,fgm,fga,tpm,ftm,fta,orb,drb,tov,ast,stl,blk,pf
function Get-Season([int]$Season) {
  $stats = Get-Json "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&isqualified=true&page=1&limit=50&seasontype=2&season=$Season"
  $stand = Get-Json "https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=$Season"

  $record = @{}
  foreach ($conf in $stand.children) {
    foreach ($e in $conf.standings.entries) {
      $s = @{}; foreach ($x in $e.stats) { $s[$x.name] = $x.value }
      $record[[string]$e.team.id] = @{ w = [int]$s.wins; l = [int]$s.losses; conf = $conf.abbreviation; pd = [double]$s.pointDifferential }
    }
  }

  $names = @{}
  foreach ($c in $stats.categories) { if ($c.names.Count) { $names[$c.name] = $c.names } }

  foreach ($t in $stats.teams) {
    $id = [string]$t.team.id
    if (-not $record.ContainsKey($id)) { throw "Season $Season team $id has stats but no record" }
    $side = @{ Own = @{}; Opponent = @{} }
    foreach ($c in $t.categories) {
      $who = ($c.displayName -split ' ')[0]
      if (-not $side.ContainsKey($who)) { continue }
      $n = $names[$c.name]
      for ($i = 0; $i -lt $n.Count; $i++) { $side[$who]["$($c.name).$($n[$i])"] = $c.values[$i] }
    }
    $row = @($Season, [int]$id, $t.team.abbreviation, $record[$id].conf, $record[$id].w, $record[$id].l, [int]$side.Own['general.gamesPlayed'])
    foreach ($who in 'Own', 'Opponent') {
      foreach ($k in 'offensive.points', 'offensive.fieldGoalsMade', 'offensive.fieldGoalsAttempted', 'offensive.threePointFieldGoalsMade', 'offensive.freeThrowsMade', 'offensive.freeThrowsAttempted', 'offensive.offensiveRebounds', 'defensive.defensiveRebounds', 'offensive.turnovers', 'offensive.assists', 'defensive.steals', 'defensive.blocks', 'general.fouls') {
        $v = $side[$who][$k]
        if ($null -eq $v) { throw "Season $Season team $id is missing $who $k" }
        $row += [int]$v
      }
    }
    , $row
  }
}

# One row per player: season,id,team,gp,min,pts,fgm,fga,tpm,tpa,ftm,fta,reb,ast,tov,stl,blk,pf
# Someone who changed teams is listed once, under the last team of that season.
function Get-Players([int]$Season, [int]$MinMinutes) {
  $j = Get-Json "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byathlete?region=us&lang=en&contentorigin=espn&isqualified=false&page=1&limit=1000&sort=general.minutes%3Adesc&seasontype=2&season=$Season"
  $at = @{}
  foreach ($c in $j.categories) { for ($i = 0; $i -lt $c.names.Count; $i++) { $at["$($c.name).$($c.names[$i])"] = $i } }
  foreach ($a in $j.athletes) {
    $v = @{}; foreach ($c in $a.categories) { $v[$c.name] = $c.values }
    $get = { param($k) $cat = ($k -split '\.')[0]; [int]$v[$cat][$at[$k]] }
    if ((& $get 'general.minutes') -lt $MinMinutes) { continue }
    $script:playerNames[[string]$a.athlete.id] = @($a.athlete.displayName, $a.athlete.position.abbreviation)
    $row = @($Season, [int]$a.athlete.id, [int]$a.athlete.teamId)
    foreach ($k in 'general.gamesPlayed', 'general.minutes', 'offensive.points', 'offensive.fieldGoalsMade', 'offensive.fieldGoalsAttempted', 'offensive.threePointFieldGoalsMade', 'offensive.threePointFieldGoalsAttempted', 'offensive.freeThrowsMade', 'offensive.freeThrowsAttempted', 'general.rebounds', 'offensive.assists', 'offensive.turnovers', 'defensive.steals', 'defensive.blocks', 'general.fouls') { $row += & $get $k }
    , $row
  }
}
function ConvertTo-Names { ($script:playerNames.GetEnumerator() | Sort-Object { [int]$_.Key } | ForEach-Object { '"' + $_.Key + '":' + (ConvertTo-Json @($_.Value) -Compress) }) -join ',' }
$playerFields = '["season","id","team","gp","min","pts","fgm","fga","tpm","tpa","ftm","fta","reb","ast","tov","stl","blk","pf"]'

function ConvertTo-Rows($Rows) {
  ($Rows | ForEach-Object { '  ' + (ConvertTo-Json @($_) -Compress) }) -join ",`n"
}

$fields = '["season","id","abbr","conf","w","l","gp","pts","fgm","fga","tpm","ftm","fta","orb","drb","tov","ast","stl","blk","pf","oPts","oFgm","oFga","oTpm","oFtm","oFta","oOrb","oDrb","oTov","oAst","oStl","oBlk","oPf"]'
$utf8 = New-Object System.Text.UTF8Encoding $false

$history = @()
foreach ($s in $FirstSeason..$LastComplete) {
  $rows = @(Get-Season $s)
  "{0}: {1} teams" -f $s, $rows.Count
  $history += $rows
  Start-Sleep -Milliseconds 300
}
[IO.File]::WriteAllText((Join-Path $dataDir 'history.js'), "// Team-season totals from ESPN's public stats feed. Built by scripts/fetch-data.ps1.`nwindow.WF_HISTORY = {`n`"fields`": $fields,`n`"rows`": [`n$(ConvertTo-Rows $history)`n]};`n", $utf8)

$now = Get-Json "https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&isqualified=true&page=1&limit=50&seasontype=2&season=$($LastComplete + 1)"
$teams = ($now.teams | ForEach-Object { '"' + $_.team.id + '":' + (ConvertTo-Json @{ name = $_.team.displayName; short = $_.team.name; abbr = $_.team.abbreviation } -Compress) }) -join ','
$current = @(Get-Season ($LastComplete + 1))
$playerNames = @{}
$currentPlayers = @(Get-Players ($LastComplete + 1) 1)
$currentNames = ConvertTo-Names
$stamp = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
[IO.File]::WriteAllText((Join-Path $dataDir 'snapshot.js'), "// Fallback copy of the current season. Built by scripts/fetch-data.ps1.`nwindow.WF_SNAPSHOT = {`n`"taken`": `"$stamp`",`n`"teams`": {$teams},`n`"fields`": $fields,`n`"rows`": [`n$(ConvertTo-Rows $current)`n],`n`"players`": {`"names`": {$currentNames},`n`"fields`": $playerFields,`n`"rows`": [`n$(ConvertTo-Rows $currentPlayers)`n]}};`n", $utf8)
"current season: $($current.Count) teams, $($currentPlayers.Count) players, saved $stamp"

# Final scores for the last three completed seasons, oldest first.
# These calibrate the matchup predictor: [season, home id, away id, home pts, away pts, neutral site]
$games = @()
foreach ($s in ($LastComplete - 2)..$LastComplete) {
  $seen = @{}
  $months = @(10, 11, 12 | ForEach-Object { '{0}{1}' -f ($s - 1), $_ }) + @(1..4 | ForEach-Object { '{0}0{1}' -f $s, $_ })
  $season = foreach ($m in $months) {
    $board = Get-Json "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=$m&limit=500"
    foreach ($ev in $board.events) {
      $c = $ev.competitions[0]
      if ($ev.season.type -ne 2 -or $c.status.type.name -ne 'STATUS_FINAL' -or $seen[$ev.id]) { continue }
      $h = $c.competitors | Where-Object { $_.homeAway -eq 'home' }
      $a = $c.competitors | Where-Object { $_.homeAway -eq 'away' }
      if ([int]$h.team.id -gt 30 -or [int]$a.team.id -gt 30) { continue }   # All-Star teams
      $seen[$ev.id] = $true
      [pscustomobject]@{ date = $ev.date; row = @($s, [int]$h.team.id, [int]$a.team.id, [int]$h.score, [int]$a.score, [int][bool]$c.neutralSite) }
    }
  }
  $season = @($season | Sort-Object date)
  "{0}: {1} games" -f $s, $season.Count
  $games += $season | ForEach-Object { , $_.row }
}
$lines = ($games | ForEach-Object { ConvertTo-Json @($_) -Compress }) -join ",`n"
[IO.File]::WriteAllText((Join-Path $dataDir 'games.js'), "// Regular-season final scores from ESPN's public scoreboard feed. Built by scripts/fetch-data.ps1.`nwindow.WF_GAMES = {`n`"fields`": [`"season`",`"home`",`"away`",`"homePts`",`"awayPts`",`"neutral`"],`n`"rows`": [`n$lines`n]};`n", $utf8)

# Every player-season with at least 250 minutes.
$playerNames = @{}
$playerRows = @()
foreach ($s in $FirstSeason..$LastComplete) {
  $rows = @(Get-Players $s 250)
  "{0}: {1} players" -f $s, $rows.Count
  $playerRows += $rows
}
[IO.File]::WriteAllText((Join-Path $dataDir 'players.js'), "// Player-season totals from ESPN's public stats feed. Built by scripts/fetch-data.ps1.`nwindow.WF_PLAYERS = {`"names`": {$(ConvertTo-Names)},`n`"fields`": $playerFields,`n`"rows`": [`n$(ConvertTo-Rows $playerRows)`n]};`n", $utf8)