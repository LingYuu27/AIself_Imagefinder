# Inspiration Engine (灵感引擎)

An advanced image scraper with a seed-based, iterative discovery workflow. This Chrome extension helps creators find visual inspiration by digging deep into multiple high-quality image sources.

## Product Design Flowchart (产品设计流程图)

```mermaid
graph TD
    A[Start: User Input Seed Keyword] --> B{Initial Search}
    B --> C[Scrape Sources: Wiki, Unsplash, Baidu, Pixabay]
    C --> D[Download Images & Track Progress]
    D --> E{Batch Complete?}
    E -- Yes --> F[Generate Keyword Recommendations]
    F --> G[Wait for User Decision]
    
    G -- "A. Resume Current" --> H[Dig deeper for same keyword]
    H --> C
    
    G -- "B. Branch Out" --> I[Start new search with selected recommendations]
    I --> C
    
    G -- "C. Start Over" --> A
```

## Features
- **Iterative Discovery**: Don't just search once; dig deeper or branch out into related concepts.
- **Multi-Source Scraping**: Integrated with Wikimedia Commons, Unsplash, Baidu Baike, and Pixabay.
- **Progress Tracking**: Real-time download progress and status updates.
- **Smart Recommendations**: Automatically suggests related search dimensions (e.g., textures, angles, concept art).

## How to Install
1. Clone this repository.
2. Open Chrome and navigate to `chrome://extensions/`.
3. Enable "Developer mode" in the top right.
4. Click "Load unpacked" and select the project folder.
