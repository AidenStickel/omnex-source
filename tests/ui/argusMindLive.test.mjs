// Argus Mind live answers (answer 14): weather (Open-Meteo), headlines (RSS), scores (ESPN's public scoreboard) and
// quick facts (DuckDuckGo instant answers, Wikipedia summaries), parsed with plain code from sample feeds.
// Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { factFromDdg, factFromWiki, forecastUrl, gameLine, geoUrl, headlines, leagueOf, newsLine, parsePlace, parseScores, scoresLine, scoreUrl, sky, weatherLine, wikiUrl, ddgUrl } from "../../src/lib/argus/mind/live.ts";

test("weather: place, forecast address, spoken line", () => {
  assert.equal(geoUrl(" Portland "), "https://geocoding-api.open-meteo.com/v1/search?name=Portland&count=1&language=en&format=json");
  assert.match(forecastUrl(45.5, -122.6, "us"), /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=45\.500&longitude=-122\.600&.+temperature_unit=fahrenheit&wind_speed_unit=mph$/);
  assert.ok(!forecastUrl(1, 2, "metric").includes("fahrenheit"));
  assert.deepEqual(parsePlace('{"results":[{"name":"Portland","latitude":45.5,"longitude":-122.6,"admin1":"Oregon"}]}'), { name: "Portland", lat: 45.5, lon: -122.6, region: "Oregon" });
  assert.equal(parsePlace('{"results":[]}'), null);
  assert.equal(parsePlace("garbage"), null);
  const f = JSON.stringify({ current: { temperature_2m: 41.2, apparent_temperature: 36.9, weather_code: 3 }, daily: { temperature_2m_max: [46.4, 50], temperature_2m_min: [35.1, 38], precipitation_probability_max: [60, 10], weather_code: [61, 0] } });
  assert.equal(weatherLine(f, "Portland"), "It's 41 degrees and cloudy in Portland, feels like 37. Today: rainy, high 46, low 35, 60% chance of rain.");
  assert.equal(weatherLine(f, "Portland", true), "Tomorrow: clear, high 50, low 38. In Portland.");
  assert.equal(weatherLine("{}", "x"), null);
  assert.deepEqual([sky(0), sky(2), sky(45), sky(73), sky(95)], ["clear", "partly cloudy", "foggy", "snowy", "stormy"]);
});

test("headlines from RSS", () => {
  const rss = `<rss><channel><title>BBC News</title><item><title><![CDATA[Storm hits coast & towns]]></title></item><item><title>Markets rally - Reuters</title></item><item><title>Markets rally - Reuters</title></item><item><title>Third</title></item><item><title>Fourth</title></item></channel></rss>`;
  assert.deepEqual(headlines(rss), ["Storm hits coast & towns", "Markets rally", "Third"]);
  assert.equal(newsLine(["A", "B"]), "Top headlines: A. B.");
  assert.equal(newsLine([]), null);
});

test("scores: leagues, games, a team's line", () => {
  assert.deepEqual([leagueOf("nba scores"), leagueOf("how did the football game go"), leagueOf("college football scores"), leagueOf("the lakers")], ["nba", "nfl", "college football", ""]);
  assert.equal(scoreUrl("nba"), "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard");
  const j = JSON.stringify({ events: [
    { competitions: [{ competitors: [{ homeAway: "home", score: "101", team: { displayName: "Los Angeles Lakers", shortDisplayName: "Lakers", name: "Lakers", abbreviation: "LAL" } }, { homeAway: "away", score: "99", team: { displayName: "Boston Celtics", shortDisplayName: "Celtics", name: "Celtics", abbreviation: "BOS" } }] }], status: { type: { shortDetail: "Final", state: "post" } } },
    { competitions: [{ competitors: [{ homeAway: "home", score: "0", team: { displayName: "Denver Nuggets", shortDisplayName: "Nuggets" } }, { homeAway: "away", score: "0", team: { displayName: "Utah Jazz", shortDisplayName: "Jazz" } }] }], status: { type: { shortDetail: "7:00 PM", state: "pre" } } },
  ] });
  const games = parseScores(j);
  assert.equal(games.length, 2);
  assert.equal(gameLine(games[0]), "Lakers 101, Celtics 99, final.");
  assert.equal(gameLine(games[1]), "Jazz at Nuggets, 7:00 PM.");
  assert.equal(scoresLine(games, "the celtics"), "Lakers 101, Celtics 99, final.");
  assert.equal(scoresLine(games, "knicks"), null);
  assert.equal(scoresLine(games, ""), "Lakers 101, Celtics 99, final. Jazz at Nuggets, 7:00 PM.");
  assert.deepEqual(parseScores("nope"), []);
});

test("quick facts", () => {
  assert.equal(ddgUrl("ada lovelace"), "https://api.duckduckgo.com/?q=ada%20lovelace&format=json&no_html=1&skip_disambig=1");
  assert.equal(wikiUrl("Ada Lovelace"), "https://en.wikipedia.org/api/rest_v1/page/summary/Ada_Lovelace");
  assert.equal(factFromDdg('{"AbstractText":"Ada Lovelace was a mathematician. She wrote the first program. Third sentence."}'), "Ada Lovelace was a mathematician. She wrote the first program.");
  assert.equal(factFromDdg('{"AbstractText":"","Answer":""}'), null);
  assert.equal(factFromWiki('{"type":"standard","extract":"Mercury is a planet. It is small."}'), "Mercury is a planet. It is small.");
  assert.equal(factFromWiki('{"type":"disambiguation","extract":"x"}'), null);
});
