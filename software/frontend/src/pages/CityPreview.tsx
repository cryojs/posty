import { Link } from 'react-router-dom';
import { PaperCityScene } from '../components/city/PaperCity';

/** /city: a test bench for the paper city (src/components/city), not linked from the site. */
export function CityPreview() {
  return (
    <div className="relative h-dvh overflow-hidden">
      <PaperCityScene className="absolute inset-0" />
      <Link to="/" className="absolute left-4 top-4 text-sm text-white/70 hover:text-white">
        ← home
      </Link>
    </div>
  );
}
