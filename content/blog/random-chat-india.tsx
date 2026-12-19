import { A } from "@/components/blog-link";
import type { BlogPost } from "@/lib/blog";

const PIB = "https://pib.gov.in/PressReleasePage.aspx?PRID=2020570";
const HITAVADA =
  "https://www.thehitavada.com/Encyc/2025/11/26/avoid-unknown-video-calls-cyber-police-warn-amid-rising-sextortion-cases.html";
const PORTAL = "https://cybercrime.gov.in";
const TRIBUNE =
  "https://www.tribuneindia.com/news/cbi-ed-police-dont-arrest-people-through-video-calls-indian-cyber-crime-coordination-centre";

export const post: BlogPost = {
  slug: "random-chat-india-safety",
  title: "Random chat in India: how to talk to strangers online safely",
  description:
    "Random chat is hugely popular in India, and so are scams that start there. The common patterns, simple rules that avoid them, and how to report (1930).",
  date: "2026-12-19",
  takeaways: [
    "The scams seen most often after random chats in India are sextortion over video calls, fake police (\"digital arrest\") calls, and money or investment requests.",
    "Most start by moving you off the chat site onto WhatsApp, Telegram or a video call. Saying no to that one step avoids most of them.",
    "Indian police and agencies don't arrest anyone over a video call, and they don't ask for money to settle a case.",
    "Report cybercrime on the 1930 helpline or at cybercrime.gov.in, and keep the evidence before you block anyone.",
  ],
  body: () => (
    <>
      <p>
        You can talk to strangers online in India safely if you stick to text,
        keep the chat on the site where it started, and never pay or send
        anything to someone you met there. Nearly every common scam needs you
        to break one of those three rules. This guide explains the patterns,
        and what to do if one reaches you anyway.
      </p>

      <h2>Random chat is big in India, and scammers know it</h2>
      <p>
        Google&rsquo;s Keyword Planner puts monthly searches in India for
        &ldquo;random chat&rdquo; in the 100,000 to 1 million range, and
        &ldquo;talk to strangers&rdquo; in the same band. A big, anonymous,
        mostly young audience is exactly what scam groups look for. The aim
        here isn&rsquo;t to scare you off. Knowing the scripts makes them easy
        to spot.
      </p>

      <h2>Three scams that start in random chats</h2>

      <h3>Sextortion over a video call</h3>
      <p>
        A friendly stranger moves the chat to WhatsApp or Instagram, then
        starts a video call that turns explicit, often with a recorded video
        playing on their side. The call is screen-recorded, and soon after
        comes a demand for money, with a threat to send the clip to your
        family or post it online. Police in several states have warned about
        rising cases and advise not accepting video calls from unknown numbers
        (<A href={HITAVADA}>The Hitavada</A>).
      </p>
      <p>
        If it happens to you, don&rsquo;t pay. Paying usually leads to more
        demands, not fewer. Save the evidence, stop replying and report it.
      </p>

      <h3>&ldquo;Digital arrest&rdquo; and fake police calls</h3>
      <p>
        Someone claiming to be from the police, the CBI, customs or a court
        says you are part of a case, sometimes linked to something you said or
        shared in a chat, and keeps you on a video call until you pay to
        &ldquo;settle&rdquo; it. The Indian Cyber Crime Coordination Centre
        (I4C) has warned that these agencies do not arrest people over video
        calls (<A href={TRIBUNE}>The Tribune</A>). A call
        like that is a scam, every time.
      </p>

      <h3>Money, investment and &ldquo;task&rdquo; offers</h3>
      <p>
        A new chat friend mentions an investment app that made them rich, or a
        part-time job that pays you to like videos. Small early payouts build
        trust before you&rsquo;re asked to deposit more. Anyone you met in a
        random chat who brings up money, crypto, trading or a job is running a
        script.
      </p>

      <h2>Rules that avoid nearly all of it</h2>
      <ul>
        <li>
          <strong>Stay on the original site.</strong> Moving to WhatsApp,
          Telegram or Instagram hands a stranger your number or profile, and
          the scams above happen there. The reason someone gives for moving
          doesn&rsquo;t matter.
        </li>
        <li>
          <strong>Stick to text.</strong> Don&rsquo;t accept video calls from
          people you met in a random chat.
        </li>
        <li>
          <strong>Keep identifying details private.</strong> That means your
          full name, college or workplace, area, phone number and social
          accounts.
        </li>
        <li>
          <strong>Never send money, UPI payments, gift cards or OTPs.</strong>{" "}
          No real friend, employer or officer needs an OTP from you.
        </li>
        <li>
          <strong>Leave early.</strong> Ending a chat costs nothing. If it
          feels like pressure, it is.
        </li>
      </ul>

      <h2>Pick a site that does some of the work</h2>
      <p>
        The site you use matters too. Look for one that is adults-only, puts
        report and block in every chat, filters out phone numbers and links,
        and deletes messages. We go through each point in our{" "}
        <A href="/blog/omegle-alternatives">
          checklist for choosing a safer random chat site
        </A>
        .
      </p>
      <p>
        <A href="/">BoredAF.lol</A> is built to that list. It is text-only and
        for adults 18+. Phone numbers, links and @handles are hidden in
        messages, which makes the &ldquo;add me on WhatsApp&rdquo; move
        harder. Report and block are one tap away, and messages from ended
        chats are deleted after 7 days. If you use the nearby map, other
        people see only an approximate spot; see{" "}
        <A href="/blog/chat-with-people-nearby-privately">
          how nearby chat can stay private
        </A>{" "}
        for how that works. Chatting is free, and the details are on our{" "}
        <A href="/safety">safety page</A>.
      </p>

      <h2>If something goes wrong</h2>
      <ol>
        <li>
          Take screenshots of the chat, the profile, any phone numbers and any
          payment requests before you block.
        </li>
        <li>
          Report the person on the site where you met them, so they can be
          removed.
        </li>
        <li>
          Call the national cybercrime helpline <strong>1930</strong> or file
          a complaint at <A href={PORTAL}>cybercrime.gov.in</A> (
          <A href={PIB}>PIB</A>). If money has just left your account, call
          1930 straight away; the sooner a fraud is reported, the better the
          chance of stopping the payment.
        </li>
        <li>
          In an emergency, or if someone threatens your safety, call{" "}
          <strong>112</strong>.
        </li>
        <li>
          Tell someone you trust. These scams work on shame, and talking about
          it takes that power away.
        </li>
      </ol>

      <h2>The short version</h2>
      <p>
        Random chat in India is a fun way to meet people if you keep it on the
        site, keep it to text and keep money out of it. Use a service with
        report, block and contact filtering. If someone crosses a line, save
        the evidence and call 1930.
      </p>
    </>
  ),
};
