import { A } from "@/components/blog-link";
import type { BlogPost } from "@/lib/blog";

const TECHCRUNCH =
  "https://techcrunch.com/2024/07/31/bumble-and-hinge-allowed-stalkers-to-pinpoint-users-locations-down-to-2-meters-researchers-say";
const MONTJOYE = "https://www.nature.com/articles/srep01376";

export const post: BlogPost = {
  slug: "chat-with-people-nearby-privately",
  title: "Chat with strangers near me without sharing your exact location",
  description:
    "Want to chat with strangers near you? Apps that show only a distance can still reveal where you are. How safe location blurring works, and habits that help.",
  date: "2026-12-19",
  takeaways: [
    "Showing only a distance can still reveal your position. In 2024, researchers located users of six dating apps, some to within 2 metres.",
    "Safe nearby chat blurs your position on the server, keeps the blur fixed and measures distances to the blurred point.",
    "Even rough location traces identify people: in one study, four points singled out 95% of 1.5 million people.",
    "Turn location off when you aren't using the nearby feature, and never confirm your street, building or routine in chat.",
  ],
  body: () => (
    <>
      <p>
        To chat with strangers near you safely, use a service that blurs your
        position on its server before anyone
        else sees it, measures distances to that blurred point, and stops using
        your location when you leave the nearby screen. Then keep your
        messages free of the details the blurred map is hiding. Each step
        closes a gap that real apps have leaked through.
      </p>

      <h2>A distance alone can give away where you are</h2>
      <p>
        Many nearby apps never show your position, only a line like &ldquo;1.2
        km away&rdquo;. That feels private, but it isn&rsquo;t if the distance
        is exact. Someone can fake their own location, check the distance to
        you from three different points, and intersect the circles. This is
        called trilateration, and it needs no hacking, only the app working as
        designed.
      </p>
      <p>
        In 2024, researchers at KU Leuven tested 15 dating apps and found that
        six leaked enough to locate users this way, in some cases to within 2
        metres. Their method used the apps&rsquo; own distance filters: move
        the fake location step by step until a profile drops out of range, and
        the edge gives the person away. The researchers said the affected apps
        have since fixed the leaks (
        <A href={TECHCRUNCH}>TechCrunch</A>).
      </p>

      <h2>Small location traces identify people</h2>
      <p>
        Blurring has limits too. A 2013 study of 15 months of phone data from
        1.5 million people found that four points, each giving a rough place
        and an hour, were enough to single out 95% of them. Making the data
        coarser helped only a little (
        <A href={MONTJOYE}>de Montjoye et al., Scientific Reports</A>).
      </p>
      <p>
        For nearby chat, this means the pattern matters more than any single
        position. An approximate spot seen once says little. The same
        approximate spot every night, plus a different one every weekday
        morning, points to a home and a workplace. That is why it matters how
        long a service keeps your location, and why your own habits matter.
      </p>

      <h2>What safe chat with strangers nearby looks like</h2>
      <h3>It happens on the server</h3>
      <p>
        If an app sends your exact coordinates to other people&rsquo;s phones
        and only blurs the dot on screen, anyone reading the network traffic
        gets the real position. The blurring has to happen before the data
        leaves the server.
      </p>
      <h3>The blur is fixed, not random each time</h3>
      <p>
        A fresh random offset on every refresh sounds safer, but it can be
        averaged out: collect enough samples and they cluster around the true
        spot. A fixed offset per person, on top of snapping to a grid, gives
        the same answer every time and so leaks nothing new.
      </p>
      <h3>Distances are measured to the blurred point</h3>
      <p>
        If the dot is blurred but the distance is calculated from your real
        position, trilateration still works. Measuring distance to the blurred
        point, and rounding it, closes that gap.
      </p>
      <h3>Location is short-lived and opt-in</h3>
      <p>
        Your position should be used only while you are on the nearby screen,
        and deleted soon after. Features that don&rsquo;t need location
        shouldn&rsquo;t ask for it.
      </p>

      <h2>How BoredAF.lol handles location</h2>
      <p>
        We built the nearby map on <A href="/">BoredAF.lol</A> around the
        points above:
      </p>
      <ul>
        <li>
          Your position is snapped to a grid of roughly 110 metres, then moved
          by a fixed offset of up to about 110 metres that is unique to you.
          Other people see that spot, typically a couple of hundred metres from
          where you are.
        </li>
        <li>
          This happens in the database. Exact coordinates never reach anyone
          else&rsquo;s browser.
        </li>
        <li>
          Distances are measured to the blurred spot and rounded to 25 metres,
          so trilateration finds only the blurred spot.
        </li>
        <li>
          Your location stops being used 10 minutes after you leave the Nearby
          screen, and stored locations are deleted after 24 hours.
        </li>
        <li>
          Random Chat never asks for your location. With a{" "}
          <A href="/pricing">Weekly Pass</A>, Region hop lets you browse other
          places on the map without sharing GPS at all.
        </li>
      </ul>
      <figure className="mt-5">
        <svg
          viewBox="0 0 320 250"
          role="img"
          aria-label="Your real position is snapped to the nearest point of a 110-metre grid, then moved by a fixed offset unique to you. Other people only ever see the shifted point."
          className="w-full rounded-2xl border-2 border-ink bg-paper"
        >
          <g className="stroke-ink/15" strokeWidth="1">
            {[40, 120, 200, 280].map((v) => (
              <g key={v}>
                <line x1={v} y1="10" x2={v} y2="210" />
                <line x1="10" y1={v - 10} x2="310" y2={v - 10} />
              </g>
            ))}
          </g>
          <g className="stroke-ink" strokeWidth="1.5" strokeDasharray="4 3" fill="none">
            <line x1="105" y1="85" x2="118" y2="108" />
            <line x1="122" y1="106" x2="186" y2="62" />
          </g>
          <circle cx="102" cy="80" r="7" className="fill-coral" />
          <circle cx="120" cy="110" r="5" className="fill-ink/40" />
          <circle cx="190" cy="60" r="8" className="fill-ink" />
          <g className="fill-ink" fontSize="11" fontWeight="600">
            <text x="20" y="66">Your real position</text>
            <text x="40" y="132">Snapped to the grid</text>
            <text x="202" y="52">What others see</text>
          </g>
          <text x="20" y="238" className="fill-ink" fontSize="11">
            Grid squares ≈ 110 m · offset fixed per person, up to ≈ 110 m
          </text>
        </svg>
        <figcaption className="mt-2 text-xs text-ink-soft">
          How the nearby map blurs your position before anyone else sees it.
          Distances are measured to the shifted point and rounded to 25 m.
        </figcaption>
      </figure>
      <p>
        The full list is on our <A href="/safety">safety and privacy page</A>{" "}
        and in the <A href="/privacy">privacy policy</A>.
      </p>

      <h2>Habits that matter more than any setting</h2>
      <ul>
        <li>
          Don&rsquo;t confirm the blurred spot. &ldquo;Yeah, that&rsquo;s my
          building&rdquo; undoes the blurring in one message.
        </li>
        <li>
          Keep routines vague. When you leave for work, which gym you use and
          where you catch the bus are all location data.
        </li>
        <li>
          Check photos before you send them anywhere: street signs, the view
          from a window and tagged locations all give places away.
        </li>
        <li>
          Turn location off for an app when you aren&rsquo;t using its nearby
          feature.
        </li>
        <li>
          If you decide to meet someone, choose a busy public place, get there
          on your own, and tell a friend where you&rsquo;ll be.
        </li>
      </ul>
      <p>
        These habits apply to random chat too. Our{" "}
        <A href="/blog/omegle-alternatives">
          checklist for choosing a safer random chat site
        </A>{" "}
        covers the rest.
      </p>

      <h2>The short version</h2>
      <p>
        Nearby chat can be private if the service blurs your position on the
        server, keeps the blur fixed, measures distances to the blurred point
        and forgets your location quickly. The last step is yours: don&rsquo;t
        type the details the map is hiding.
      </p>
    </>
  ),
};
