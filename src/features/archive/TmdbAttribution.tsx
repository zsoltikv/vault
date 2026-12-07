export function TmdbAttribution() {
  return (
    <div className="tmdb-attribution">
      <a
        href="https://www.themoviedb.org/"
        target="_blank"
        rel="noreferrer noopener"
        aria-label="The Movie Database (TMDB)"
      >
        <img
          src={import.meta.env.BASE_URL + "tmdb-mark.svg"}
          alt="TMDB"
          className="tmdb-mark"
        />
      </a>
      <p>
        This product uses the TMDB API but is not endorsed or certified by TMDB.
      </p>
    </div>
  );
}
