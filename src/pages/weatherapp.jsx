
import React, { useEffect, useState, useMemo, useRef } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { format } from "date-fns";
import { useSpring, animated } from "react-spring";
import html2canvas from "html2canvas";
import "./weatherapp.css";

const RAPIDAPI_HOST = "weatherapi-com.p.rapidapi.com";

async function rapidApiFetch(path, params = {}) {
  const url = `https://${RAPIDAPI_HOST}${path}`;
  const qs = new URLSearchParams(params).toString();
  const fullUrl = qs ? `${url}?${qs}` : url;
  const res = await fetch(fullUrl, {
    method: "GET",
    headers: {
      "x-rapidapi-key": import.meta.env.VITE_WEATHER_KEY,
      "x-rapidapi-host":"weatherapi-com.p.rapidapi.com",
    },

  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Failed to fetch`);
  }
   return res.json();
  }

  

function moonPhase(date) {
  const lp = 2551443;
  const newMoon = new Date("2001-01-01T00:00:00Z").getTime() / 1000;
  const now = Math.floor(date.getTime() / 1000);
  return ((now - newMoon) % lp) / lp;
}
function uvColor(uv) {
  if (uv == null) return "#999";
  if (uv <= 2) return "#16a34a";
  if (uv <= 5) return "#f59e0b";
  if (uv <= 7) return "#f97316";
  if (uv <= 10) return "#ef4444"; 
  return "#7c2d12";
}


export default function WeatherApp() {
  const [query, setQuery] = useState("");
  const [unit, setUnit] = useState(
    () => localStorage.getItem("wa_unit") || "metric"
  );
  const [theme, setTheme] = useState(
    () => localStorage.getItem("wa_theme") || "dark"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [current, setCurrent] = useState(null);
  const [hourly, setHourly] = useState([]);
  const [daily, setDaily] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("wa_favs")) || [];
    } catch {
      return [];
    }
  });
  const [place, setPlace] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("wa_place")) || null;
    } catch {
      return null;
    }
  });
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [compact, setCompact] = useState(false);

  const searchRef = useRef(null);
  const appRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    localStorage.setItem("wa_theme", theme);
  }, [theme]);
  useEffect(() => localStorage.setItem("wa_unit", unit), [unit]);
  useEffect(() => localStorage.setItem("wa_favs", JSON.stringify(favorites)), [
    favorites,
  ]);

  // keyboard shortcuts
  useEffect(() => {
    function onKey(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key.toLowerCase() === "d") setTheme((t) => (t === "dark" ? "light" : "dark"));
      if (e.key.toLowerCase() === "c") setCompact((c) => !c);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (place) fetchWeatherForCoords(place.query || `${place.lat},${place.lon}`, place.name);
  }, []);

  async function fetchWeatherForCoords(q, label) {
    setLoading(true);
    setError(null);
    try {
      const data = await rapidApiFetch("/forecast.json", {
        q,
        days: 7,
        aqi: "yes",
        alerts: "yes",
      });

      // map current
      setCurrent({
        temp_c: data.current.temp_c,
        temp_f: data.current.temp_f,
        feelslike_c: data.current.feelslike_c,
        feelslike_f: data.current.feelslike_f,
        humidity: data.current.humidity,
        wind_mph: data.current.wind_mph,
        wind_kph: data.current.wind_kph,
        uv: data.current.uv,
      });

      // hourly (concatenate forecastday hours)
      const hours = [];
      data.forecast.forecastday.forEach((d) => {
        if (Array.isArray(d.hour)) d.hour.forEach((h) => hours.push(h));
      });
      setHourly(hours.slice(0, 24));

      // daily
      setDaily(
        data.forecast.forecastday.map((d) => ({
          dt: d.date_epoch,
          temp: { day: d.day.avgtemp_c },
          sunrise: Math.floor(new Date(`${d.date} ${d.astro.sunrise}`).getTime() / 1000),
          sunset: Math.floor(new Date(`${d.date} ${d.astro.sunset}`).getTime() / 1000),
          weather: [{ main: d.day.condition.text }],
        }))
      );

      // alerts
      setAlerts((data.alerts && data.alerts.alert) ? data.alerts.alert : []);

      const loc = {
        name: data.location.name + (data.location.region ? ", " + data.location.region : "") + ", " + data.location.country,
        lat: data.location.lat,
        lon: data.location.lon,
        query: q,
      };
      setPlace(loc);
      localStorage.setItem("wa_place", JSON.stringify(loc));

      if (data.alerts && data.alerts.alert && data.alerts.alert.length) {
        setShowAlertModal(true);
        notifyUser(`Weather alert for ${loc.name}`);
      }
    } catch (e) {
      setError(e.message || "Failed to fetch");
    } finally {
      setLoading(false);
    }
  }

  async function fetchCoords(city) {
    if (!city) {
      setError("Please enter a city");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await fetchWeatherForCoords(city, city);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setError("Geolocation not supported");
    navigator.geolocation.getCurrentPosition(
      (pos) => fetchWeatherForCoords(`${pos.coords.latitude},${pos.coords.longitude}`, "My Location"),
      () => setError("Failed to get location")
    );
  }

  function addFavorite() {
    if (!place) return;
    if (!favorites.some((f) => f.lat === place.lat && f.lon === place.lon)) {
      setFavorites([place, ...favorites].slice(0, 10));
    }
  }
  function removeFavorite(i) {
    setFavorites(favorites.filter((_, idx) => idx !== i));
  }

  function notifyUser(text) {
    if (!("Notification" in window)) return;
    if (Notification.permission === "granted") new Notification(text);
    else if (Notification.permission !== "denied")
      Notification.requestPermission().then((p) => p === "granted" && new Notification(text));
  }

  async function doShare() {
    if (navigator.share && place && current) {
      try {
        await navigator.share({
          title: `Weather — ${place.name}`,
          text:
            unit === "metric"
              ? `Current: ${Math.round(current.temp_c)}°C`
              : `Current: ${Math.round(current.temp_f)}°F`,
          url: window.location.href,
        });
      } catch {
        setError("Share failed");
      }
    } else setError("Share not supported");
  }

  async function downloadScreenshot() {
    if (!appRef.current) return setError("Nothing to capture");
    try {
      const canvas = await html2canvas(appRef.current);
      const url = canvas.toDataURL("image/png");
      const a = document.createElement("a");
      a.href = url;
      a.download = `weather-${place ? place.name : "snapshot"}.png`;
      a.click();
    } catch {description
      setError("Screenshot failed");
    }
  }

  async function startVoiceSearch() {
    if (!("webkitSpeechRecognition" in window) && !("SpeechRecognition" in window)) {
      setError("Voice not supported");
      return;
    }
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.onresult = (e) => {
      const text = e.results[0][0].transcript;
      setQuery(text);
      fetchCoords(text);
    };
    rec.onerror = () => setError("Voice recognition error");
    rec.start();
  }

  const hourlyChartData = useMemo(
    () =>
      hourly.map((h) => ({
        time: format(new Date(h.time_epoch * 1000), "HH:mm"),
        temp: Math.round(unit === "metric" ? h.temp_c : h.temp_f),
        pop: Math.round(h.chance_of_rain ?? h.pop ?? 0),
      })),
    [hourly, unit]
  );

  const tempAnim = useSpring({
    number: unit === "metric" ? (current?.temp_c || 0) : (current?.temp_f || 0),
    config: { tension: 170, friction: 26 },
  });

  function sunriseProgress() {
    if (!daily?.[0]) return 0;
    const now = Date.now() / 1000;
    const sunrise = daily[0].sunrise || 0;
    const sunset = daily[0].sunset || 0;
    if (!sunrise || !sunset) return 0;
    if (now < sunrise) return 0;
    if (now > sunset) return 100;
    return Math.round(((now - sunrise) / (sunset - sunrise)) * 100);
  }

  const moon = moonPhase(new Date());

  

  return (
    <div className={`weather-app ${compact ? "compact" : ""}`} ref={appRef} aria-live="polite">
      <div className="bg-layer" aria-hidden />

      <aside className="sidebar" aria-label="Sidebar">
        <h2 className="logo">WeatherApp ✨</h2>

        <div className="controls">
          <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search city or ZIP" aria-label="Search city" />
          <div className="controls-row">
            <button onClick={() => fetchCoords(query)} aria-label="Search">Search</button>
            <button onClick={useMyLocation} aria-label="Use my location">My Loc</button>
            <button onClick={startVoiceSearch} aria-label="Voice search">🎤</button>
          </div>

          <div className="controls-row">
            <button onClick={addFavorite} aria-label="Add favorite">☆</button>
            <button onClick={() => { downloadScreenshot(); }} aria-label="Download screenshot">📸</button>
          </div>
        </div>

        <div className="favorites">
          <h3>Favorites</h3>
          {favorites.length === 0 && <div className="empty">No favorites</div>}
          {favorites.map((f, i) => (
            <div key={i} className="fav-item">
              <button className="fav-open" onClick={() => fetchWeatherForCoords(f.query || `${f.lat},${f.lon}`, f.name)}>{f.name}</button>
              <div>
                <button onClick={() => removeFavorite(i)}>Del</button>
              </div>
            </div>
          ))}
        </div>

        <div className="theme-unit">
          <button onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}>{theme === "dark" ? "Light" : "Dark"}</button>
          <button onClick={() => setUnit((u) => { const next = u === "metric" ? "imperial" : "metric"; if (place) fetchWeatherForCoords(place.query || `${place.lat},${place.lon}`, place.name); return next; })}>{unit === "metric" ? "°C" : "°F"}</button>
        </div>

        <div className="sidebar-foot">
          <button onClick={() => { notifyUser("Hello from WeatherApp"); }}>Notify</button>
          <button onClick={doShare}>Share</button>
          <div className="kbd-hint">Shortcuts: Ctrl+K, D (theme), C (compact)</div>
        </div>
      </aside>

      <main className="main-panel" role="main">
        {loading && <div className="loading">Loading...</div>}
        {error && <div className="error" role="alert">{error}</div>}

        {place && current ? (
          <>
            <div className="current-weather animated-panel" aria-live="polite">
              <div className="cw-row">
                <div>
                  <h1>{place.name}</h1>
                  <div className="temp"><animated.span>{tempAnim.number.to((n) => Math.round(n))}</animated.span>°{unit === "metric" ? "C" : "F"}</div>
                  <div className="details">
                    <span>Feels {Math.round(unit === "metric" ? current.feelslike_c : current.feelslike_f)}°</span>
                    <span>Humidity {current.humidity}%</span>
                    <span>Wind {unit === "metric" ? Math.round(current.wind_kph) + " kph" : Math.round(current.wind_mph) + " mph"}</span>
                  </div>
                </div>

                <div className="cw-right">
                  <div className="uv-badge" style={{ background: uvColor(current.uv) }} title={`UV ${current.uv}`} aria-label={`UV ${current.uv}`}>{current.uv}</div>
                  <div className="moon">{(moon < 0.02 || moon > 0.98) ? "🌑" : moon < 0.25 ? "🌒" : moon < 0.5 ? "🌓" : moon < 0.75 ? "🌔" : "🌕"}</div>
                </div>
              </div>

              <div className="sun-progress">
                <div className="sun-row">
                  <div>Sunrise: {daily?.[0] ? format(new Date(daily[0].sunrise * 1000), "HH:mm") : "--"}</div>
                  <div>Sunset: {daily?.[0] ? format(new Date(daily[0].sunset * 1000), "HH:mm") : "--"}</div>
                </div>
                <div className="progress-bar" aria-hidden>
                  <div className="progress" style={{ width: `${sunriseProgress()}%` }} />
                </div>
              </div>
            </div>

            <div className="two-columns">
              <div className="left-col">
                <section className="hourly-chart fade-in" aria-label="Hourly chart">
                  <h4>Next 24 hours</h4>
                  <div className="chart-row">
                    <div className="chart-main">
                      {hourlyChartData.length > 0 ? (
                        <ResponsiveContainer width="100%" height={220}>
                          <LineChart data={hourlyChartData}>
                            <XAxis dataKey="time" />
                            <YAxis />
                            <Tooltip />
                            <Line type="monotone" dataKey="temp" stroke="#8884d8" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      ) : <div>No hourly data</div>}
                    </div>

                    <div className="sparkline">
                      <h5>Precip %</h5>
                      {hourlyChartData.length > 0 ? (
                        <ResponsiveContainer width={120} height={80}>
                          <LineChart data={hourlyChartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                            <Line type="monotone" dataKey="pop" stroke="#06b6d4" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      ) : null}
                    </div>
                  </div>
                </section>

                <section className="daily-forecast">
                  {daily.map((d, i) => (
                    <div key={i} className="day-card" style={{ "--i": i }}>
                      <div>{format(new Date(d.dt * 1000), "EEE")}</div>
                      <div className="day-temp">{Math.round(d.temp.day)}°</div>
                      <div className="day-desc">{d.weather[0].main}</div>
                    </div>
                  ))}
                </section>
              </div>

              <aside className="right-col">
                {alerts.length > 0 && (
                  <div className="alerts">
                    <h4>Alerts</h4>
                    {alerts.map((a, i) => (
                      <div key={i} className="alert-card" style={{ "--i": i }}>
                        <div className="alert-title">{a.headline || a.event || a.tags || "Alert"}</div>
                        <div className="alert-desc">{a.desc || a.description || a.info || ""}</div>
                        <div className="alert-meta">From: {a.severity || a.sender_name || "N/A"}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="map-panel hover-animate">
                  <h4>Map</h4>
                  <div className="map-wrap">
                    <iframe title="map" src={`https://www.openstreetmap.org/export/embed.html?bbox=${place.lon - 0.5}%2C${place.lat - 0.5}%2C${place.lon + 0.5}%2C${place.lat + 0.5}&layer=mapnik&marker=${place.lat}%2C${place.lon}`} />
                  </div>
                </div>

                <div className="tools">
                  <button onClick={() => notifyUser(`Current ${unit === "metric" ? Math.round(current.temp_c) + "°C" : Math.round(current.temp_f) + "°F"} at ${place.name}`)}>Quick Notify</button>
                  <button onClick={doShare}>Share</button>
                  <button onClick={downloadScreenshot}>Save Image</button>
                </div>
              </aside>
            </div>
          </>
        ) : (
          <div className="placeholder">Search a city or use your location to start</div>
        )}

        {showAlertModal && alerts.length > 0 && (
          <div className="modal" role="dialog" aria-modal="true">
            <div className="modal-content">
              <h3>Weather Alerts</h3>
              {alerts.map((a, i) => (
                <div key={i} className="modal-alert">
                  <strong>{a.headline || a.event}</strong>
                  <p>{a.desc || a.description || a.info || ""}</p>
                </div>
              ))}
              <div className="modal-actions">
                <button onClick={() => setShowAlertModal(false)}>Close</button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
