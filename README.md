# OpenScientific

## Site sections

- `index.html` introduces the site and previews the three newest articles and two newest simulations.
- `news.html` contains the featured story, full article feed, topic filters, and search.
- `simulations.html` lists all experiments; the logo always returns to Home.

News previews come from `data/articles.json`, sorted by publication date. Simulation previews come from `data/simulations.json`, sorted by their ISO date (`YYYY-MM-DD`). Add a simulation page, preview image, and catalog entry to show it automatically on both Home and Simulations. See [CONTENT_GUIDE.md](CONTENT_GUIDE.md).

## Interactive simulations

The **Simulations** navigation tab opens `simulations.html`, the collection of interactive experiments. The temperature card opens `temperature.html`.

The temperature page uses the dependency-free Canvas component in `js/temperature-sim.js` and `css/temperature-sim.css`, with initial temperatures of 600 K and 40 K. The component's license is in `TEMPERATURE-LICENSE`. The experiment is public and can be linked directly.

**Orbital Explorer** opens at [orbital-explorer.html](orbital-explorer.html). Serve this directory over HTTP to run it locally. The browser reads three static files under [data/orbital-explorer](data/orbital-explorer) once at page load.

- [satellites.csv](data/orbital-explorer/satellites.csv) holds the latest saved CelesTrak GP elements. Keep the header, UTC epochs and one row per catalog ID. The reader matches both NORAD catalog numbers and international designators.
- [catalog.json](data/orbital-explorer/catalog.json) holds the mission details and [iers.json](data/orbital-explorer/iers.json) contains daily Earth orientation values. Each row gives MJD, x and y polar motion in arcseconds, UT1 minus UTC in seconds, and the observation or prediction flag.
- The browser calculates positions with SGP4, Earth rotation and WGS84. The clock follows UTC inside a seven-day window around the selected satellite’s epoch. Older snapshots open in replay mode. A manual CSV import lasts only until reload.
- Run the model checks with node --test tests/orbital-explorer.test.cjs. [Credits and licenses](orbital-explorer-credits.txt) cover the images, icons, font, data and propagation library.

**Orbits, on the edge** opens at `orbital.html`. It runs directly in a browser with plain JavaScript and Canvas 2D; no build, packages, or backend are required. Open the HTML file directly or serve this directory with a static server. Fonts and navigation icons use the site's existing CDNs; the physics and controls work offline.

- Click to place a body; drag in the direction of travel to set its velocity. Click an existing body to edit mass, speed, and angle. Coordinate inputs provide keyboard placement.
- Run, pause, step, replay the last setup, or start with a binary orbit, planetary system, three-body encounter, or blank canvas. Up to 24 bodies are supported.
- Compare an offset copy with the first body's x coordinate shifted by 0.001 units. Dashed trails, RMS separation, and a logarithmic history chart reveal divergence. Changing comparison mode rewinds the experiment.
- Edits make the current arrangement the new initial state. Reset replays that state. Fit view finds escaping bodies; Shift-drag/right-drag pans. Canvas arrow keys pan and Space toggles playback.
- The model uses dimensionless softened gravity (G = 1, ε = 0.06) and velocity Verlet with smaller steps near close encounters. Bodies do not collide or merge. The displayed energy drift measures integration error, not chaos. Both copies share the same time steps.

The engine is in `js/orbital-physics.js`, the reusable UI is in `js/orbital-sim.js`, and scoped styles are in `css/orbital-sim.css`. Embed it by loading those files and calling `new OrbitalSimulation(container)`; call `.destroy()` when removing it. Verify the numerical model with `node --test tests/orbital-physics.test.cjs` from the project root.

A responsive science and technology website with news and interactive simulations, built for GitHub Pages.

![OpenScientific Banner](https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&q=80&w=1200&h=300)

## 🚀 Features

- **Clean, Modern Design** - Beautiful UI with smooth animations
- **Responsive** - Works perfectly on desktop, tablet, and mobile
- **Easy Content Management** - Add articles by editing a single JSON file
- **Category Filtering** - Technology, Science, and Space categories
- **Fast Loading** - Optimized images and efficient code
- **SEO Friendly** - Proper meta tags and semantic HTML

## 📝 Adding New Articles

Articles are managed through a simple JSON file. No coding knowledge required!

1. Open `data/articles.json`
2. Add your article following the template
3. Commit and push to GitHub
4. Your site updates automatically in 1-2 minutes

**See [CONTENT_GUIDE.md](CONTENT_GUIDE.md) for detailed instructions.**

### Quick Example

```json
{
  "id": 7,
  "title": "Your Article Title",
  "excerpt": "Brief description here",
  "category": "tech",
  "date": "Nov 20, 2025",
  "image": "https://images.unsplash.com/photo-...",
  "content": "<p>Full article content with HTML...</p>"
}
```

## 🌐 Deployment to GitHub Pages

### First Time Setup

1. **Create a GitHub Repository**
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO.git
   git push -u origin main
   ```

2. **Enable GitHub Pages**
   - Go to your repository on GitHub
   - Navigate to Settings → Pages
   - Source: Deploy from branch `main`
   - Folder: `/ (root)`
   - Click Save

3. **Access Your Site**
   - Your site will be live at: `https://YOUR_USERNAME.github.io/YOUR_REPO/`
   - Wait 2-3 minutes for the first deployment

### Updating Content

Simply edit `data/articles.json` and push:

```bash
git add data/articles.json
git commit -m "Add new article"
git push
```

GitHub Pages will rebuild automatically!

## 🏗️ Project Structure

```
openscientific/
├── index.html              # Overview and recent previews
├── news.html               # Featured news, filters, and search
├── article.html            # Article detail page
├── category.html           # Category listing page
├── simulations.html        # Interactive experiment collection
├── temperature.html        # Temperature simulation
├── css/
│   └── styles.css         # All styles
├── js/
│   ├── data.js            # Loads articles from JSON
│   ├── app.js             # News page logic
│   ├── home.js            # Homepage news previews
│   ├── simulations.js     # Shared simulation catalog renderer
│   ├── article.js         # Article page logic
│   ├── category.js        # Category page logic
│   └── main.js            # Global functionality (subscribe toast)
├── data/
│   ├── articles.json      # ⭐ EDIT THIS to add articles
│   └── simulations.json   # Add simulation previews here
├── CONTENT_GUIDE.md       # Detailed content management guide
└── README.md              # This file
```

## 💻 Local Development (Optional)

If you want to test changes locally before pushing:

### Option 1: Python (Recommended)

```bash
# Navigate to project folder
cd openscientific

# Python 3
python -m http.server 8000

# Open http://localhost:8000 in your browser
```

### Option 2: Node.js

```bash
# Install live-server globally
npm install -g live-server

# Run in project folder
live-server
```

### Option 3: VS Code Live Server Extension

1. Install "Live Server" extension in VS Code
2. Right-click `index.html` → "Open with Live Server"

## 🎨 Customization

### Changing Colors

Edit CSS variables in `css/styles.css`:

```css
:root {
    --primary: #00f2ff;      /* Main accent color */
    --bg-dark: #0a0a12;      /* Background */
    --text-main: #ffffff;     /* Text color */
}
```

### Adding New Categories

1. Add articles with the new category in `articles.json`
2. Add a topic filter on `news.html`
3. Keep the main navigation focused on News and Simulations

## 📋 Article Format Reference

Each article needs these fields:

| Field | Required | Type | Example |
|-------|----------|------|---------|
| `id` | ✅ Yes | Number | `7` |
| `title` | ✅ Yes | String | `"Article Title"` |
| `excerpt` | ✅ Yes | String | `"Brief description"` |
| `category` | ✅ Yes | String | `"tech"` `"science"` `"space"` |
| `date` | ✅ Yes | String | `"Nov 20, 2025"` |
| `image` | ✅ Yes | URL | `"https://..."` |
| `content` | ✅ Yes | HTML | `"<p>Content...</p>"` |

## 🖼️ Images

**Recommended source**: [Unsplash](https://unsplash.com/) (free, high-quality images)

**Optimize URLs** with these parameters:
```
?auto=format&fit=crop&q=80&w=800
```

**Example**:
```
https://images.unsplash.com/photo-1234567890?auto=format&fit=crop&q=80&w=800
```

## 🐛 Troubleshooting

### Articles not loading?
- Check `data/articles.json` is valid JSON ([use jsonlint.com](https://jsonlint.com/))
- Make sure file is in `data/` folder
- Check browser console for errors (F12)

### GitHub Pages not updating?
- Wait 2-3 minutes for rebuild
- Check GitHub Actions tab for build status
- Hard refresh browser (Ctrl+Shift+R)

### Images not showing?
- Verify image URL works in browser
- Check URL has proper parameters
- Use HTTPS URLs only

## 📄 License

Feel free to use this template for your own projects! 

## 🤝 Contributing

This is a template project. Fork it and make it your own!

---

**Built with ❤️ for GitHub Pages**

For detailed content management instructions, see [CONTENT_GUIDE.md](CONTENT_GUIDE.md)
