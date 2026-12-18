# theme Specification

## Purpose

Give the whole app a light and a dark appearance. The system setting chooses between them unless the user picks one, and the user's pick is remembered in the browser.

## Requirements

### Requirement: Every surface has a dark appearance

In the dark theme every page, every panel, every menu and the canvas SHALL be drawn with the dark values of the shared colour tokens (`ui-foundation`); in the light theme, with the light values. No surface SHALL stay in the other theme's appearance. The canvas SHALL be drawn in the resolved theme, which is the user's choice or, when the choice is to follow the system, the system's setting.

#### Scenario: Pages in the dark theme

- **WHEN** the resolved theme is dark and the sign-in page, the registration page, the library, the editor, the settings page and the admin page are each opened
- **THEN** each page's background and text use the dark token values

#### Scenario: Editor surfaces in the dark theme

- **WHEN** the resolved theme is dark and the user opens a map, the node context menu, the chat panel and the note panel
- **THEN** the canvas, the menu and both panels are dark, and no white surface remains

#### Scenario: Pages in the light theme

- **WHEN** the resolved theme is light and the same pages and editor surfaces are opened
- **THEN** each uses the light token values

### Requirement: The theme follows the system by default

While the browser holds no theme choice, the choice SHALL be 跟随系统. While the choice is 跟随系统, by default or because the user chose it, the app SHALL follow the system's colour-scheme setting. A change of the system setting while a page is open SHALL apply to that page at once, without a reload.

#### Scenario: System in dark mode

- **WHEN** the browser holds no theme choice, the system setting is dark and the user opens the library
- **THEN** the library is shown in the dark theme

#### Scenario: System in light mode

- **WHEN** the browser holds no theme choice, the system setting is light and the user opens the library
- **THEN** the library is shown in the light theme

#### Scenario: System changes while the page is open

- **WHEN** the choice is 跟随系统, the library is open in the light theme and the system setting changes to dark
- **THEN** the library is shown in the dark theme without a reload

### Requirement: The session menu holds a three-state theme switch

The session menu SHALL hold a theme switch with exactly three states: 浅色, 深色 and 跟随系统. Every page that shows the session menu SHALL therefore offer it; below 640 px the editor offers it where `responsive-viewing` puts the session menu's entries.

- Choosing 浅色 or 深色 SHALL show the app in that theme whatever the system setting is. Choosing 跟随系统 SHALL follow the system setting.
- The switch SHALL mark the current choice: exactly one of the three states is marked.

#### Scenario: The switch is on the signed-in pages

- **WHEN** a signed-in user opens the library, a map's editor, the settings page and the admin page
- **THEN** each page's session menu offers 浅色, 深色 and 跟随系统

#### Scenario: Override the system

- **WHEN** the system setting is light and the user chooses 深色
- **THEN** the page is shown in the dark theme

#### Scenario: Back to the system

- **WHEN** the system setting is light, the choice is 深色 and the user chooses 跟随系统
- **THEN** the page is shown in the light theme

#### Scenario: The current choice is marked

- **WHEN** the browser holds no theme choice and the user opens the session menu, then chooses 深色 and reloads the page
- **THEN** 跟随系统 is the one marked state before the choice, and 深色 is the one marked state after it and after the reload

### Requirement: The choice is remembered in the browser

The theme choice SHALL be stored in the browser and SHALL apply to every later page load in that browser, across reloads and across sign-out. It SHALL NOT be stored with the account: another browser SHALL start by following the system.

#### Scenario: Reload keeps the choice

- **WHEN** the system setting is light, the user chooses 深色 and reloads the page
- **THEN** the page is shown in the dark theme

#### Scenario: Another browser does not inherit the choice

- **WHEN** a user who chose 深色 in one browser signs in from a browser that holds no theme choice and whose system setting is light
- **THEN** the pages there are shown in the light theme

### Requirement: No page paints in the wrong theme first

A page SHALL be in the resolved theme from its first paint; it SHALL NOT show the other theme and then switch. Applying the theme before the app becomes interactive SHALL log no console error.

#### Scenario: Stored dark choice on a light system

- **WHEN** the browser holds the choice 深色, the system setting is light and any page is loaded
- **THEN** the first paint is dark, the page never shows the light theme, and no console error is logged

### Requirement: Pages without the session menu have no theme switch

A page that does not show the session menu SHALL show no theme switch: the sign-in page `/login`, the registration page `/register`, the not-found page, and a status page (`page-states`) that shows no session menu. Such a page SHALL follow the choice stored in the browser, or the system setting when no choice is stored.

#### Scenario: Stored choice on the sign-in page

- **WHEN** the browser holds the choice 深色, the system setting is light and a signed-out visitor opens `/login`
- **THEN** the page is shown in the dark theme and offers no theme switch

#### Scenario: No stored choice on the registration page

- **WHEN** the browser holds no theme choice, the system setting is dark and a signed-out visitor opens `/register`
- **THEN** the page is shown in the dark theme and offers no theme switch

#### Scenario: Not-found and map status pages

- **WHEN** the browser holds the choice 深色, the system setting is light and a signed-in user opens `/no-such-page` and `/maps/does-not-exist`
- **THEN** each page is shown in the dark theme and offers no theme switch

### Requirement: An unknown stored choice follows the system

A stored theme choice that is none of the three states SHALL be treated as 跟随系统.

#### Scenario: Unknown stored value

- **WHEN** the browser holds a theme choice that is not one of the three states, the system setting is dark and a page is loaded
- **THEN** the page is shown in the dark theme
