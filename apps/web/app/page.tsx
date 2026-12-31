import Link from "next/link";
import Image from "next/image";
import { WorkOrder } from "@/components/landing/work-order";
import "@/components/landing/landing.css";

const START_HREF = "/technicians";
const PRO_HREF = "/auth/signup?role=professional";

const SERVICES = [
  ["Plumbing", "Plumbing"],
  ["Electrical", "Electrical"],
  ["Carpentry", "Carpentry"],
  ["Painting", "Painting"],
  ["Cleaning", "Cleaning"],
  ["HVAC", "HVAC"],
  ["Appliance repair", "Appliance Repair"],
  ["Landscaping", "Landscaping"],
  ["Moving", "Moving"],
  ["General handyman", "General Handyman"],
] as const;

const CHECKS = [
  {
    term: "ID review",
    text: "Professionals upload an ID when they sign up. Our team reviews it and approves or rejects the application.",
  },
  {
    term: "The verified badge",
    text: "Approved professionals carry a verified badge on their profile and in search results, so you can tell them apart.",
  },
  {
    term: "Reviews after the job",
    text: "When a job is completed, the customer can rate and review the professional. The rating shows on their profile.",
  },
  {
    term: "A person settles disputes",
    text: "If a booking is disputed, an admin looks at it and makes the call.",
  },
];

export default function Home() {
  return (
    <div className="kr">
      <main>
        <section className="kr-hero" aria-labelledby="hero-h">
          <div className="kr-wrap kr-hero-grid">
            <div className="kr-hero-copy">
              <h1 id="hero-h" className="kr-h1">
                Hire a skilled professional. Pay when the work is done.
              </h1>
              <div>
                <p className="kr-lede">
                  Professionals upload an ID that our team reviews, and approved
                  ones carry a verified badge. You choose how to pay: hold the
                  money in escrow until you’re happy with the work, or pay cash.
                </p>
                <div className="kr-actions">
                  <Link className="kr-btn kr-btn--solid" href={START_HREF}>
                    Get started
                  </Link>
                  <Link className="kr-btn kr-btn--ghost" href={PRO_HREF}>
                    Join as a professional
                  </Link>
                </div>
              </div>
            </div>
            <div id="how-it-works" className="kr-hero-ticket kr-anchor">
              <WorkOrder />
            </div>
          </div>
          <div className="kr-wrap">
            <div className="kr-ruler" aria-hidden="true" />
          </div>
        </section>

        <section className="kr-section" aria-labelledby="checks-h">
          <div className="kr-wrap kr-split">
            <div className="kr-split-head">
              <h2 id="checks-h" className="kr-h2">
                Know who you’re hiring before you book.
              </h2>
            </div>
            <div className="kr-sheet">
              <dl>
                {CHECKS.map((c) => (
                  <div className="kr-row" key={c.term}>
                    <dt>{c.term}</dt>
                    <dd>{c.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        <section
          id="services"
          className="kr-section kr-trades kr-anchor"
          aria-labelledby="services-h"
        >
          <div className="kr-wrap">
            <div className="kr-slip">
              <h2 id="services-h" className="kr-field-label">
                Service needed
              </h2>
              <p className="kr-trade-run">
                {SERVICES.map(([label, category], i: number) => (
                  <span key={category}>
                    <Link href={`/technicians?category=${encodeURIComponent(category)}`}>{label}</Link>
                    {i < SERVICES.length - 1 ? ", " : " and "}
                  </span>
                ))}
                <Link href={START_HREF}>more</Link>.
              </p>
            </div>
          </div>
        </section>
      </main>

      <section className="kr-dark kr-pros" aria-labelledby="pros-h">
        <div className="kr-wrap">
          <div className="kr-ruler kr-ruler--on-ink" aria-hidden="true" />
        </div>
        <div className="kr-wrap kr-pros-grid">
          <div>
            <h2 id="pros-h" className="kr-h2">
              Let customers find you, and set your own price.
            </h2>
            <p className="kr-pros-copy">
              Create a profile, upload your ID, and once you’re approved you can
              accept booking requests and quote your price. On escrow jobs the
              money is released to you when the customer is happy. On cash jobs,
              you confirm when you’ve been paid.
            </p>
            <div className="kr-actions">
              <Link className="kr-btn kr-btn--sky" href={PRO_HREF}>
                Create a professional account
              </Link>
              <Link className="kr-link" href="/auth/login">
                Log in
              </Link>
            </div>
          </div>

          {/* The professional's side of the same sample job. Decorative. */}
          <div className="wo kr-pros-slip" aria-hidden="true">
            <div className="wo-head">
              <p className="wo-kicker">New request</p>
              <p className="wo-title">Install two ceiling fans</p>
            </div>
            <div className="wo-tear" />
            <div className="wo-body">
              <div className="wo-fields">
                <div className="wo-field">
                  <span>Where</span>
                  <strong>Gwarinpa, Abuja</strong>
                </div>
                <div className="wo-field">
                  <span>Your price</span>
                  <strong className="wo-price">₦38,000</strong>
                </div>
                <div className="wo-field">
                  <span>Date</span>
                  <strong>Saturday morning</strong>
                </div>
              </div>
              <p className="wo-accepted">You accepted this request</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="kr-footer">
        <div className="kr-wrap kr-footer-grid">
          <Link href="/">
            <Image
              src="/logo.png"
              width={500}
              height={123}
              alt="Krafta"
              className="kr-footer-logo"
            />
          </Link>
          <p className="kr-footer-note">
            &copy; {new Date().getFullYear()} Krafta
          </p>
        </div>
      </footer>
    </div>
  );
}