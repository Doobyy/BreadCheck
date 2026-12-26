export default function App() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">B</div>
        <div>
          <p className="eyebrow">PATH OF EXILE 2</p>
          <h1>BreadCheck</h1>
        </div>
        <span className="status">MVP rebuild baseline</span>
      </header>
      <section className="welcome">
        <p className="eyebrow">NEW FOUNDATION</p>
        <h2>Stash scanning, built around real item data.</h2>
        <p className="intro">The previous prototype has been cleared from this branch. The next implementation will build the image library, PoE Ninja links, screenshot recognition, stack quantity reading, and stash valuation as one tested workflow.</p>
        <div className="steps">
          <div><span>01</span><strong>Build item library</strong><small>Canonical items and reference images</small></div>
          <div><span>02</span><strong>Identify stash items</strong><small>Find occupied slots and exact variants</small></div>
          <div><span>03</span><strong>Read stack sizes</strong><small>OCR the Arabic quantity independently</small></div>
          <div><span>04</span><strong>Calculate stash value</strong><small>Aggregate items and apply market prices</small></div>
        </div>
      </section>
      <footer>Clean MVP baseline · No scanner or pricing functionality has been implemented yet.</footer>
    </main>
  )
}
