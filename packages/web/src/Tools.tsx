import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MIN_PLAYERS } from "@exquisite-fruit/core";
import { isMuted, setMuted } from "./sound.ts";
import { SheetDemo, TableDemo } from "./Demo.tsx";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

const SPEAKER = "M4 9.3C5.8 9.1 6.6 9.2 7.9 9L12.6 5.2C12.9 9.6 12.8 14.6 12.5 18.9L7.8 15.1C6.5 15 5.4 15.1 4.1 14.8C3.8 13 3.9 11 4 9.3Z";

export const icons = {
  soundOn: (
    <Icon>
      <path d={SPEAKER} />
      <path d="M15.6 9.2C16.8 10.6 16.9 13.3 15.5 14.9" />
      <path d="M18.2 6.6C20.6 9.4 20.7 14.8 18.1 17.6" />
    </Icon>
  ),
  soundOff: (
    <Icon>
      <path d={SPEAKER} />
      <path d="M15.8 9.6L20.6 14.6" />
      <path d="M20.4 9.3L15.9 14.9" />
    </Icon>
  ),
  table: (
    <Icon>
      <path d="M12 6.9C15 6.8 17.2 9.1 17.1 12.1C17 15 14.8 17.2 11.9 17.1C9 17 6.8 14.9 6.9 11.9C7 9.1 9.2 6.9 12 6.9Z" />
      <path d="M10 3.6C11.4 3.1 12.8 3.2 14.1 3.7" />
      <path d="M9.9 20.4C11.3 20.9 12.7 20.8 14.2 20.3" />
      <path d="M3.6 10C3.2 11.3 3.2 12.8 3.7 14.1" />
      <path d="M20.4 9.9C20.8 11.3 20.8 12.8 20.3 14.1" />
    </Icon>
  ),
  howToPlay: (
    <Icon>
      <path d="M8.6 8.4C8.7 5.9 10.4 4.6 12.3 4.7C14.4 4.8 15.8 6.3 15.6 8.2C15.4 10.2 13.4 10.8 12.4 12.3C12 13 12 14 12.1 15" />
      <path d="M12 19.1L12.1 19.3" strokeWidth={2.6} />
    </Icon>
  ),
  credits: (
    <Icon>
      <path d="M12 3.4C16.9 3.3 20.7 7.1 20.6 12.1C20.5 16.9 16.8 20.7 11.9 20.6C7.1 20.5 3.3 16.8 3.4 11.9C3.5 7.2 7.2 3.5 12 3.4Z" />
      <path d="M12.1 10.8C11.9 12.9 12 14.8 12.2 16.9" />
      <path d="M12 7.6L12.05 7.7" strokeWidth={2.6} />
    </Icon>
  ),
};

export function IconButton({ label, icon, onClick, pressed }: { label: string; icon: ReactNode; onClick: () => void; pressed?: boolean }) {
  return (
    <button className="mini icon" type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      {icon}
    </button>
  );
}

function SoundToggle() {
  const [on, setOn] = useState(!isMuted());
  function toggle() {
    setOn(!on);
    setMuted(on);
  }
  return <IconButton label={on ? "Sound on" : "Sound off"} icon={on ? icons.soundOn : icons.soundOff} pressed={on} onClick={toggle} />;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Rendered at the body so the header's stacking context can't put it underneath the table.
  return createPortal(
    <>
      <div className="backdrop" onClick={onClose} />
      <div className="modal" role="dialog" aria-label={title}>
        <div className="meta">
          <span>{title}</span>
          <button className="mini" type="button" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  );
}

/** Sound, How to play and Credits, shown in the header of every screen. `children` go first. */
export function Tools({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState<"how" | "credits" | null>(null);
  const close = () => setOpen(null);
  return (
    <span className="tools">
      {children}
      <SoundToggle />
      <IconButton label="How to play" icon={icons.howToPlay} onClick={() => setOpen("how")} />
      <IconButton label="Credits" icon={icons.credits} onClick={() => setOpen("credits")} />
      {open === "how" && (
        <Modal title="How to play" onClose={close}>
          <HowToPlay />
        </Modal>
      )}
      {open === "credits" && (
        <Modal title="Credits" onClose={close}>
          <Credits />
        </Modal>
      )}
    </span>
  );
}

function HowToPlay() {
  return (
    <div className="prose">
      <p>
        Play together on a voice or video call. One person starts a room and shares its code; everyone else joins with
        the code and a name. You need at least {MIN_PLAYERS} players, and bots can fill empty seats.
      </p>
      <ol>
        <li>
          Everyone secretly writes an answer to a trivia question at the bottom of their own sheet. It can be anything
          at all. Then, pass your paper to the left.
        </li>
        <li>
          Next, the chain of players to your left will collaboratively write a question for your trivia answer. The
          player you just passed to writes the first three words of the question and passes it on. Each player after the
          first writes an additional two words, until the final player who writes just one word ending with a question
          mark. The catch is that each player is working with limited information: they can see only the answer at the
          bottom, and the last word that was written for the question so far.
        </li>
      </ol>
      <SheetDemo />
      <ol start={3}>
        <li>Everyone is doing this simultaneously, so many sheets are going around the table at the same time.</li>
      </ol>
      <TableDemo />
      <ol start={4}>
        <li>
          Finally, after all the questions are written, it is time to give the questions a try! The player who wrote the
          last word of the question reads it to the player to their left, who hasn't seen any part of this question or
          its answer. It might surprise you which questions are answerable!
        </li>
      </ol>
    </div>
  );
}

const FONTS: [string, string, string][] = [
  ["Source Serif 4", "Frank Grießhammer, Adobe", "OFL"],
  ["Reenie Beanie", "James Grieshaber", "OFL"],
  ["Caveat", "Impallari Type", "OFL"],
  ["Nanum Pen Script", "NHN Corporation", "OFL"],
  ["Shadows Into Light, Covered By Your Grace, Indie Flower, Architects Daughter, Gloria Hallelujah", "Kimberly Geswein", "OFL"],
  ["Gochi Hand", "Juan Pablo del Peral", "OFL"],
  ["Kalam", "Indian Type Foundry", "OFL"],
  ["Patrick Hand", "Patrick Wagesreiter", "OFL"],
  ["Just Another Hand, Special Elite", "Astigmatic", "Apache 2.0"],
  ["Courier Prime", "Alan Dague-Greene", "OFL"],
  ["Cutive Mono", "Vernon Adams", "OFL"],
  ["IBM Plex Mono", "IBM", "OFL"],
  ["Space Mono", "Colophon Foundry", "OFL"],
  ["Anonymous Pro", "Mark Simonson", "OFL"],
];

const SOUNDS: [string, string, string, string][] = [
  ["Writing with inkpen, Writing with feltpen", "stephan", "https://commons.wikimedia.org/wiki/File:Writing_with_inkpen.ogg", "public domain"],
  ["Turning a page", "planish", "https://commons.wikimedia.org/wiki/File:Turning_a_page.ogg", "public domain"],
  ["Book Turn Page 1", "esperri", "https://freesound.org/people/esperri/sounds/119126/", "CC0"],
  ["FallingPens", "joseserrano555", "https://freesound.org/people/joseserrano555/sounds/547649/", "CC0"],
  ["Pencils drop", "Mafon2", "https://freesound.org/people/Mafon2/sounds/255892/", "CC0"],
  ["Paper Unfolding Quickly", "coolernow123", "https://freesound.org/people/coolernow123/sounds/547980/", "CC0"],
  ["opening_note", "dalexgray", "https://freesound.org/people/dalexgray/sounds/711853/", "CC0"],
  ["Unfold a map", "Breviceps", "https://freesound.org/people/Breviceps/sounds/447931/", "CC0"],
  ["es-papershuffle", "eddies2000", "https://freesound.org/people/eddies2000/sounds/448463/", "CC0"],
  ["Heavy wooden door close mansion", "elliott.klein", "https://freesound.org/people/elliott.klein/sounds/367221/", "CC0"],
];

function Credits() {
  return (
    <div className="prose">
      <p>
        <a href="https://tmcaylifeasapuzzle.wordpress.com/2014/05/16/curriculum-vitae-exquisite-fruit/" target="_blank" rel="noreferrer">
          Exquisite Fruit
        </a>{" "}
        is a pen-and-paper game invented by tmcay, first played in 2008 as “The Greg Pliska Game” and named Exquisite
        Fruit by Katherine Bryant.
      </p>
      <p>This online version is by Ben Pall.</p>
      <h3>Fonts</h3>
      <ul>
        {FONTS.map(([name, by, licence]) => (
          <li key={name}>
            {name}: {by} ({licence})
          </li>
        ))}
      </ul>
      <h3>Sounds</h3>
      <ul>
        {SOUNDS.map(([name, by, url, licence]) => (
          <li key={url}>
            <a href={url} target="_blank" rel="noreferrer">{name}</a>: {by} ({licence})
          </li>
        ))}
      </ul>
      <h3>Bot answers</h3>
      <p>
        Drawn from <a href="https://www.wikidata.org/" target="_blank" rel="noreferrer">Wikidata</a> (CC0), plus
        hand-picked animals, titles, people and characters.
      </p>
    </div>
  );
}
