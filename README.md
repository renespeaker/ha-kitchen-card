# KÃ¼chenkarte fÃ¼rs Wall Panel

Eine Küchenseite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer). Eine einzige Karte füllt die ganze Ansicht und zeigt Backofen, Geschirrspüler und Kochfeld, dazu unten Waschmaschine und Trockner. Gedacht für Geräte von Siemens, Bosch, Neff und Gaggenau über die Integration **Home Connect**.

![Vorschau mit Beispieldaten, hell](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel](docs/vorschau-dunkel.png)

*Vorschau mit Beispieldaten.*

Die Karte hat dasselbe Aussehen wie die anderen Wall-Panel-Karten (`ha-start2-card`, `ha-weather-card`, `ha-traffic-card`, `ha-cam-card`): gleiche Farben, Schrift, Kartenecken und Überschriften, hell und dunkel, siehe [docs/design-system.md](docs/design-system.md). Sie ist fest auf 1280 × 1024 entworfen und skaliert sich als Ganzes auf die Fläche, die sie bekommt.

## Was die Karte zeigt

- **Kopfzeile:** was gerade läuft („Backofen heizt · noch 18 Min.“), darunter die anderen Geräte und Nachfüll-Hinweise, rechts „Fertig um“ je laufendem Gerät.
- **Backofen:** Ring mit Restzeit und Fortschritt, Programm, Garraumtemperatur, Pause / Weiter / Stopp (Stopp fragt einmal nach), Programmwahl, Wecker als Timer mit Schnellwahl (zählt sekundengenau runter, ■ stellt ihn ab), Kindersicherung, Innenlicht, Tür.
- **Geschirrspüler:** Fortschritt in %, „fertig um“, Programmwahl, Salz und Klarspüler (gelb, wenn fast leer), Leiser, Tür.
- **Kochfeld:** Grafik mit vier Zonen und Abzug in der Mitte (Rahmen leuchtet, wenn das Kochfeld an ist; welche Zone heizt, meldet Home Connect nicht), Wecker mit Schnellwahl, Kindersicherung, Dunstabzug (falls vorhanden), Status.
- **Wäsche-Leiste:** Waschmaschine und Trockner mit Programm, Optionen, Fortschritt, „fertig um“ bzw. „fertig seit“, i-Dos und „Wäsche rausnehmen“.
- **Fenster zum Starten:** Antippen der Wäsche-Leiste öffnet ein Fenster mit Programm, Temperatur, Schleudern, VarioPerfect bzw. Trocknungsziel und „Fertig um“. Start nutzt den Dienst `home_connect.set_program_and_options`. Läuft schon etwas, gibt es dort Pause und Stopp.
- Ganz oben in jeder Gerätespalte der **Strom-Schalter**, alle auf einer Höhe.

## Fernstart

Home Connect lässt Programme nur starten, wenn am Gerät **Fernstart** eingeschaltet ist. Die Karte liest das aus (`binary_sensor.*_fernstart`) und sagt Bescheid, wenn es aus ist. Pause, Stopp, Licht, Kindersicherung und Wecker gehen auch ohne.

Das **Kochfeld** lässt sich über Home Connect nicht einschalten (Sicherheitssperre des Herstellers, Fehler „PowerState currently not available or writable“). Die Karte zeigt seinen Strom deshalb nur an. Wer es trotzdem probieren will: `cooktop_power: true`.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-kitchen-card` eintragen, Typ **Dashboard**.
3. „Küchenkarte fürs Wall Panel“ herunterladen und den Browser neu laden.

Ohne HACS: `dist/ha-kitchen-card.js` nach `/config/www/` kopieren und unter Einstellungen → Dashboards → Ressourcen als `/local/ha-kitchen-card.js` (JavaScript-Modul) eintragen.

## Ansicht anlegen

Die Karte braucht eine Ansicht vom Typ **Panel (eine Karte)**:

```yaml
type: panel
title: Küche
path: kuche
cards:
  - type: custom:ha-kitchen-card
    theme: auto              # light | dark | auto
```

Das reicht meistens: Die Karte findet die Home-Connect-Geräte selbst und ordnet ihre Entitäten über die Registry zu, egal wie die Entitäten heißen. Wird etwas nicht erkannt, den Gerätenamen aus Home Assistant eintragen ([vollständiges Beispiel](examples/wandpanel.yaml)):

| Option | Bedeutung |
|---|---|
| `theme` | `light` (Standard), `dark` oder `auto` (folgt Home Assistant) |
| `devices.oven` / `dishwasher` / `cooktop` / `washer` / `dryer` | Gerätename oder device_id; `false` blendet ein Gerät aus. Auch `{ device: Backofen, entities: { door: sensor.x } }` für einzelne Entitäten |
| `programs.oven` / `programs.dishwasher` | Liste der Programme für die Knöpfe (Name wie in Home Assistant oder Schlüssel), sonst die ersten sechs |
| `alarm_presets` | Schnellwahl des Kochfeld-Weckers in Minuten, Standard `[1, 3, 5, 10, 15, 20, 30, 60]` |
| `oven_alarm_presets` | Schnellwahl des Backofen-Weckers in Minuten, Standard `[5, 10, 15, 30]` |
| `laundry_room` | Raum hinter Waschmaschine und Trockner, Standard „Bad“; `false` blendet ihn aus |
| `cooktop_power` | `true` zeigt beim Kochfeld einen Schalter statt nur „an/aus“ (Standard: nur anzeigen) |
| `height` | Höhe der Karte, Standard ganze Ansicht |

## Entwicklung

```sh
npm test        # Logik-Tests
npm run build   # dist/ha-kitchen-card.js aus src/ bauen
```
