export default function Home() {
  return (
    <main className="admin">
      <h1>Listing TV</h1>
      <div className="card">
        <p><a href="/display/demo">TV display (demo)</a> — open this URL on the Raspberry Pi.</p>
        <p><a href="/ask/demo">Buyer Q&amp;A chat (demo)</a> — what the QR code opens.</p>
        <p><a href="/admin">Admin</a> — edit listings, see leads and questions.</p>
      </div>
    </main>
  );
}
