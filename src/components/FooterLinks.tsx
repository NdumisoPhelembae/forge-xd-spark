import { Link } from "@tanstack/react-router";

// Links shown in every page footer, next to the copyright line.
export function FooterLinks() {
  return (
    <nav aria-label="Legal" className="flex flex-wrap gap-x-6 gap-y-2">
      <Link to="/privacy-policy" className="hover:text-primary-foreground">
        Privacy policy
      </Link>
      <Link to="/terms" className="hover:text-primary-foreground">
        Terms
      </Link>
      <Link to="/contact" className="hover:text-primary-foreground">
        Contact
      </Link>
    </nav>
  );
}
