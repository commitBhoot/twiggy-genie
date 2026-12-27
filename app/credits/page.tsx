import photos from "../../data/photos.json";

export const metadata = { title: "Photo and video credits, Twiggy Genie" };

export default function Credits() {
  return (
    <main className="friend">
      <section className="group">
        <h1>Photo and video credits</h1>
        <p className="lede">These photos show what each dish usually looks like, not a restaurant’s own plate. They come from Wikimedia Commons under free licences, and we cropped and shrank them. The other dishes are drawn.</p>
        <p>The titles, channel names and view counts of trending videos come from YouTube API Services. By using them you agree to the <a className="link" href="https://www.youtube.com/t/terms">YouTube Terms of Service</a>. Google’s <a className="link" href="https://policies.google.com/privacy">privacy policy</a> applies to them. Twiggy does not show the videos and sends nothing about you to YouTube. The videos belong to their creators, who do not work with the restaurants named beside them.</p>
        <ul className="people">
          {Object.entries(photos).map(([dish, p]) => (
            <li key={dish}><h2>{dish}</h2><p><a className="link" href={p.page}>{p.title}</a> by {p.author}, <a className="link" href={p.license_url}>{p.license}</a></p></li>
          ))}
        </ul>
        <a className="btn" href="/">Go to Twiggy</a>
      </section>
    </main>
  );
}
