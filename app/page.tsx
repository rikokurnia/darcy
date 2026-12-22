import { ArrowUpRight } from "lucide-react";
import { Print, Logo } from "./landing/print";
import { HeroArt } from "./landing/hero";
import { Steps, Stream } from "./landing/steps";
import { Providers } from "./landing/providers";
import { Motion } from "./landing/motion";
import { Landscape } from "./landing/terrain";
import "./landing/home.css";

export const metadata = {
  title: "Darcy | AI inference on Stellar",
  description:
    "Compare AI providers across four chains and pay per token in USDC on Stellar.",
};
const docs = "/models#api-setup";

function Launch() {
  return (
    <a className="pill" href="/models">
      Launch app <ArrowUpRight />
    </a>
  );
}

export default function Home() {
  return (
    <main className="darcy" id="top">
      <Motion />
      <Print />
      <div role="banner" className="frame topbar">
        <Logo />
        <div role="navigation" aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#providers">Providers</a>
          <a href={docs}>Docs</a>
        </div>
        <Launch />
      </div>
      <section className="frame intro">
        <div className="pitch">
          <h1>
            Choose your model.
            <br />
            Darcy finds the
            <br />
            <span>cheapest route.</span>
          </h1>
          <p>
            Darcy compares available providers across four chains for your
            model. Pay per token in USDC on Stellar. Your available yield covers
            part of the cost.
          </p>
          <div className="actions">
            <a className="pill" href="/models">
              Explore models <ArrowUpRight />
            </a>
            <a className="pill outline" href={docs}>
              View API docs
            </a>
          </div>
        </div>
        <HeroArt />
      </section>
      <Stream id="ripple" />
      <Steps />
      <Providers />
      <div role="contentinfo" className="closing">
        <div className="frame bottom">
          <div>
            <Logo />
            <p>AI inference on Stellar.</p>
          </div>
          <div>
            <strong>Product</strong>
            <a href="/models">Models</a>
            <a href="/vault">Vault</a>
            <a href="/treasury">Treasury</a>
          </div>
          <div>
            <strong>Developers</strong>
            <a href={docs}>API docs</a>
            <a href="/models#quickstart">Quickstart</a>
          </div>
          <Launch />
        </div>
        <Landscape />
      </div>
    </main>
  );
}
