import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { PUBLISHED_PRICES_USD } from '@qualcanvas/shared';
import { isQcWalkEaseEnabled } from '../utils/qcWalkEase';

interface GuideSection {
  id: string;
  title: string;
  icon: string;
  content: React.ReactNode;
}

// Intrinsic sizes reserve space before lazy loading. Narrow navigator/mobile
// screenshots must not be stretched into tall, blurry full-column pictures.
const GUIDE_IMAGE_DIMENSIONS: Record<string, readonly [number, number]> = {
  '/guide/01-login.png': [1280, 800],
  '/guide/01-login-dark.png': [1440, 900],
  '/guide/03-new-canvas-templates.png': [1440, 900],
  '/guide/05-toolbar.png': [1040, 86],
  '/guide/06-add-transcript.png': [1280, 800],
  '/guide/07-transcript-node.png': [1280, 800],
  '/guide/08-canvas-workspace.png': [1440, 900],
  '/guide/12-navigator.png': [224, 754],
  '/guide/13-ai-dropdown.png': [1440, 900],
  '/guide/15-analyze-menu.png': [1440, 900],
  '/guide/18-export-dropdown.png': [1440, 900],
  '/guide/19-share-modal.png': [1440, 900],
  '/guide/20-pricing-current-20261007.png': [1104, 610],
  '/guide/23-command-palette.png': [1440, 900],
  '/guide/24-mobile-canvas.png': [375, 812],
  '/guide/25-dark-mode.png': [1280, 800],
};

function Screenshot({ src, alt, caption }: { src: string; alt: string; caption?: string }) {
  const effectiveSrc = isQcWalkEaseEnabled() && src === '/guide/01-login.png' ? '/guide/01-login-dark.png' : src;
  const dimensions = GUIDE_IMAGE_DIMENSIONS[effectiveSrc];
  const webpSrc = effectiveSrc.endsWith('.png') ? effectiveSrc.replace(/\.png$/, '.webp') : undefined;
  return (
    <figure className="my-6">
      <picture>
        {webpSrc && <source srcSet={webpSrc} type="image/webp" />}
        <img
          src={effectiveSrc}
          alt={alt}
          width={dimensions?.[0]}
          height={dimensions?.[1]}
          style={dimensions ? { width: dimensions[0], aspectRatio: `${dimensions[0]} / ${dimensions[1]}` } : undefined}
          className="mx-auto h-auto w-auto max-w-full rounded-xl border border-gray-200 shadow-lg dark:border-gray-700"
          loading="lazy"
          decoding="async"
        />
      </picture>
      {caption && (
        <figcaption className="mt-2 text-center text-sm text-gray-500 dark:text-gray-400 italic">{caption}</figcaption>
      )}
    </figure>
  );
}

function ProTip({ children }: { children: React.ReactNode }) {
  return (
    <div className="my-4 flex items-start gap-3 rounded-xl bg-brand-50 dark:bg-brand-900/20 px-4 py-3 border border-brand-200 dark:border-brand-800">
      <svg
        className="h-5 w-5 text-brand-500 shrink-0 mt-0.5"
        fill="none"
        viewBox="0 0 24 24"
        strokeWidth={1.5}
        stroke="currentColor"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 18v-5.25m0 0a6.01 6.01 0 0 0 1.5-.189m-1.5.189a6.01 6.01 0 0 1-1.5-.189m3.75 7.478a12.06 12.06 0 0 1-4.5 0m3.75 2.383a14.406 14.406 0 0 1-3 0M14.25 18v-.192c0-.983.658-1.823 1.508-2.316a7.5 7.5 0 1 0-7.517 0c.85.493 1.509 1.333 1.509 2.316V18"
        />
      </svg>
      <p className="text-sm text-brand-800 dark:text-brand-200 leading-relaxed">{children}</p>
    </div>
  );
}

function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="my-4 space-y-3">
      {steps.map((step, i) => (
        <li key={i} className="flex items-start gap-3">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 dark:bg-brand-900/40 text-xs font-bold text-brand-700 dark:text-brand-300">
            {i + 1}
          </span>
          <span className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed pt-0.5">{step}</span>
        </li>
      ))}
    </ol>
  );
}

const SECTIONS: GuideSection[] = [
  {
    id: 'getting-started',
    title: 'Getting Started',
    icon: '1',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          QualCanvas is a visual workspace for qualitative research. Sign up for free with Google or email, then create
          your first canvas to begin coding interview data.
        </p>
        <Screenshot
          src="/guide/01-login.png"
          alt="QualCanvas login page"
          caption="Sign in with Google, email, or an access code"
        />
        <Steps
          steps={[
            'Visit qualcanvas.com and click "Start Free" or "Sign In".',
            'Choose Google or create an email account with your name, email and password. No card is needed for the Free plan.',
            'On the first screen, paste your own transcript to start coding straight away, or answer the two optional starting questions and choose a template or a blank canvas.',
            'Use Transcript → Paste Text to add a short practice paragraph. Give it a title, then save it.',
            'Highlight one sentence, type a short code name and press Enter. Your saved coded excerpt is your first result.',
          ]}
        />
        <Screenshot
          src="/guide/03-new-canvas-templates.png"
          alt="Canvas template picker"
          caption="Choose a methodology template or start with a blank canvas"
        />
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          A template gives you starter codes to adapt; it does not decide your findings. Start with a blank canvas if
          you prefer to build your own structure.
        </p>
        <ProTip>
          The Get started guide tracks five steps automatically as you save your own work. You can dismiss it and bring
          it back from Help. Sample material is labelled and can be removed without deleting your own work.
        </ProTip>
        <a
          className="inline-block text-sm font-semibold text-brand-700 underline dark:text-brand-300"
          href="/help/first-code.html"
        >
          Watch the 89-second captioned coding lesson, or follow its written example
        </a>
      </>
    ),
  },
  {
    id: 'workspace',
    title: 'The Canvas Workspace',
    icon: '2',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          The canvas workspace is where all your research happens. It's built on an infinite, zoomable canvas where you
          can arrange transcripts, codes, memos, and analysis nodes visually.
        </p>
        <Screenshot
          src="/guide/08-canvas-workspace.png"
          alt="Canvas workspace with data"
          caption="The canvas workspace with transcripts, codes, edges, memos, and analysis nodes"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Key Areas</h3>
        <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Toolbar (top):</strong> Primary data tools (Transcript, Survey, Code, Memo) plus dropdown menus for
            AI, Tools, Export, and Analysis.
          </li>
          <li>
            <strong>Navigator (left sidebar):</strong> Shows all your codes and sources at a glance. Click any code to
            see its coded passages.
          </li>
          <li>
            <strong>Canvas (center):</strong> The infinite workspace where you drag, connect, and arrange nodes.
          </li>
          <li>
            <strong>Status bar (bottom):</strong> Shows document count, coding progress, collaboration status, and zoom
            level.
          </li>
          <li>
            <strong>Controls (bottom-left):</strong> Zoom in/out, fit view, and toggle interactivity.
          </li>
        </ul>
        <Screenshot
          src="/guide/05-toolbar.png"
          alt="Toolbar with dropdown menus"
          caption="The toolbar with AI, Tools, and Export dropdown menus"
        />
        <ProTip>Press Ctrl+K anytime to open the Command Palette and search for any action instantly.</ProTip>
      </>
    ),
  },
  {
    id: 'transcripts',
    title: 'Adding Transcripts',
    icon: '3',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Everything starts with your data. Import interview transcripts by pasting text, uploading CSV files, or
          dragging .txt files directly onto the canvas.
        </p>
        <Steps
          steps={[
            'Click the "Transcript" button in the toolbar (or press Ctrl+K and type "transcript").',
            'Choose "Paste Text" to enter text directly, or "Import CSV" for batch import.',
            "Give your transcript a title (e.g., the participant's pseudonym).",
            'The transcript appears as a node on the canvas that you can drag and resize.',
          ]}
        />
        <Screenshot
          src="/guide/06-add-transcript.png"
          alt="Adding a transcript"
          caption="Click the Transcript button to add interview data to your canvas"
        />
        <ProTip>Import multiple interviews from a single CSV file using columns for title and content.</ProTip>
      </>
    ),
  },
  {
    id: 'codes',
    title: 'Creating Codes',
    icon: '4',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Codes are the labels you use to tag themes in your data. Think of them as colored highlighters: each code
          marks a concept you want to track across interviews.
        </p>
        <Steps
          steps={[
            'Click the "Code" button in the toolbar.',
            'Type your code name (e.g., "Trust Issues", "Barriers to Care").',
            'Press Enter. A new code node appears on the canvas with a unique color.',
            'Create as many codes as you need. Pro plan users get unlimited codes.',
          ]}
        />
        <Screenshot
          src="/guide/12-navigator.png"
          alt="Canvas with codes in navigator"
          caption="Color-coded codes visible in the navigator sidebar with frequency bars"
        />
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Each code gets a distinct color so you can instantly see which themes appear where. You can organize codes
          into hierarchies using the Hierarchy tool in the Tools menu.
        </p>
        <ProTip>
          Use short, descriptive code names. You can always rename them later by double-clicking the code node.
        </ProTip>
      </>
    ),
  },
  {
    id: 'coding',
    title: 'Coding Your Data',
    icon: '5',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Coding is the core activity: you select text in a transcript and assign it to a code. Lines automatically
          connect transcripts to codes, creating a visual network of your analysis.
        </p>
        <Steps
          steps={[
            'Click on a transcript node to open it.',
            'Select (highlight) a passage of text that represents a theme.',
            'A popup appears. Choose the code to assign.',
            'A colored edge connects the transcript to the code, showing the relationship.',
            'Repeat across all your transcripts to build a rich coding network.',
          ]}
        />
        <Screenshot
          src="/guide/07-transcript-node.png"
          alt="Transcript node with text visible"
          caption="A transcript node on the canvas. Select text to start coding"
        />
        <ProTip>
          A frequently used code is not automatically an important finding. Read its passages in context and keep a memo
          explaining your interpretation.
        </ProTip>
      </>
    ),
  },
  {
    id: 'navigator',
    title: 'Code Navigator',
    icon: '6',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          The Code Navigator in the left sidebar gives you a real-time overview of your codebook. It shows every code
          with a frequency bar indicating how often each code was used.
        </p>
        <Screenshot
          src="/guide/12-navigator.png"
          alt="Code navigator sidebar"
          caption="The Codes tab shows all codes sorted by frequency with color-coded bars"
        />
        <Steps
          steps={[
            'Click "Codes" tab to see all codes sorted by frequency or alphabetically.',
            'Click any code to highlight its connections on the canvas and see all coded passages.',
            'Click "Sources" tab to see all transcripts with their coding coverage.',
            'Use the filter box to search for specific codes.',
          ]}
        />
        <ProTip>Toggle between "By count" and "A-Z" sorting to see your most-used codes vs. alphabetical order.</ProTip>
      </>
    ),
  },
  {
    id: 'analysis',
    title: 'Analysis Tools',
    icon: '7',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          QualCanvas includes 13 analysis tools organized into three categories; the most used are described below.
          Click the "Analyze" button in the toolbar to add analysis nodes to your canvas.
        </p>
        <Screenshot
          src="/guide/15-analyze-menu.png"
          alt="Analysis tools menu"
          caption="The Analyze menu groups tools by research task"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Available Analysis Types</h3>
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mt-4 mb-1">
          Text Analysis
        </p>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Text Search:</strong> Find patterns across transcripts with regex support.
          </li>
          <li>
            <strong>Word Cloud:</strong> Visualize word frequency across coded passages.
          </li>
          <li>
            <strong>Sentiment:</strong> Positive/negative/neutral analysis of coded text.
          </li>
        </ul>
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mt-4 mb-1">
          Coding Analysis
        </p>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Statistics:</strong> Code frequency, distribution, and coverage metrics.
          </li>
          <li>
            <strong>Co-occurrence:</strong> Matrix showing which codes appear together.
          </li>
          <li>
            <strong>Coding Query:</strong> Boolean AND/OR/NOT queries on your codings.
          </li>
          <li>
            <strong>Clustering:</strong> Group similar coded segments together.
          </li>
        </ul>
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300 mt-4 mb-1">
          Frameworks & Comparison
        </p>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Framework Matrix:</strong> Case x Question grid for structured analysis.
          </li>
          <li>
            <strong>Comparison:</strong> Compare coding patterns across transcripts.
          </li>
          <li>
            <strong>Theme Map:</strong> Visual theme proportions across your data.
          </li>
        </ul>
        <ProTip>
          Choose a tool, check its settings, then press Run computation. Run computation again after changing your
          transcripts or codes; a saved result does not refresh automatically. Frequency counts are coded excerpts, not
          numbers of people or proof of importance.
        </ProTip>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'AI Features',
    icon: '8',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          QualCanvas connects to OpenAI, Anthropic, and Google AI to assist with coding and analysis. AI runs on your
          own account with the provider, so you pay them directly and QualCanvas never charges for AI. Account → AI has
          a step-by-step guide to creating and connecting a key.
        </p>
        <Screenshot
          src="/guide/13-ai-dropdown.png"
          alt="AI tools dropdown"
          caption="Four AI-powered tools in the AI menu"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">AI Tools</h3>
        <ul className="space-y-2 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Auto-Code:</strong> Scan transcripts and apply codes by keyword or regex pattern.
          </li>
          <li>
            <strong>AI Code:</strong> Get intelligent coding suggestions based on your existing codebook.
          </li>
          <li>
            <strong>AI Chat:</strong> Ask questions about your data in natural language. Get answers with citations.
          </li>
          <li>
            <strong>Summarize:</strong> Generate concise overviews of transcripts or coded passages.
          </li>
        </ul>
        <Steps
          steps={[
            'Go to Account Settings and add your API key (OpenAI, Anthropic, or Google).',
            'Click the "AI" dropdown in the toolbar.',
            'Choose the AI tool you want to use.',
            'Follow the prompts. AI suggestions are always reviewed by you before applying.',
          ]}
        />
        <ProTip>
          Try AI Chat with "What are the main themes across all interviews?" It searches all your transcripts and
          synthesizes an answer.
        </ProTip>
      </>
    ),
  },
  {
    id: 'cases',
    title: 'Cases & Cross-Case',
    icon: '9',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Group transcripts into cases (e.g., by participant, site, or time period) and compare coding patterns across
          cases using the framework matrix.
        </p>
        <Steps
          steps={[
            'Open Tools > Cases from the toolbar.',
            'Create a new case and assign transcripts to it.',
            'Add attributes to cases (e.g., age, location, role).',
            'Use Tools > Cross-Case to compare coding patterns across cases.',
          ]}
        />
        <ProTip>
          Cases are powerful for multi-site studies: compare coding patterns between different research sites or
          participant groups.
        </ProTip>
      </>
    ),
  },
  {
    id: 'ethics',
    title: 'Ethics & Compliance',
    icon: '10',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          QualCanvas includes built-in ethics and compliance tools to help you manage consent, anonymize data, and
          maintain an audit trail for your research.
        </p>
        <Steps
          steps={[
            'Open Tools > Ethics from the toolbar.',
            'Record consent for each participant with status tracking.',
            'Set data retention dates and anonymization policies.',
            'Anonymize transcripts by entering each name or place and its replacement (whole-word find and replace).',
            'View the full audit trail of all actions on your canvas.',
          ]}
        />
        <ProTip>
          Set up ethics compliance before adding data. It's easier to track consent from the start than to retroactively
          add it.
        </ProTip>
      </>
    ),
  },
  {
    id: 'export',
    title: 'Import & Export',
    icon: '11',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Export your work in multiple formats for publication, sharing, or interoperability with other qualitative
          analysis tools.
        </p>
        <Screenshot
          src="/guide/18-export-dropdown.png"
          alt="Export options"
          caption="Export PNG, HTML/MD reports, QDPX export and import"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Export Formats</h3>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>PNG Image:</strong> Save your canvas as a high-resolution image.
          </li>
          <li>
            <strong>HTML/Markdown Report:</strong> Generate a formatted analysis report with excerpts and statistics.
          </li>
          <li>
            <strong>Word Report:</strong> In Export → Report, choose Word to download an editable .docx report.
          </li>
          <li>
            <strong>QDPX:</strong> Export for NVivo and ATLAS.ti interoperability (open standard).
          </li>
          <li>
            <strong>CSV:</strong> Export codebook, codings, or excerpts as spreadsheets.
          </li>
          <li>
            <strong>Codebook:</strong> Export your complete codebook with definitions and frequencies.
          </li>
        </ul>
        <ProTip>
          QDPX is the open standard for qualitative data exchange. Use it to move projects between QualCanvas, NVivo,
          and ATLAS.ti.
        </ProTip>
      </>
    ),
  },
  {
    id: 'collaboration',
    title: 'Collaboration',
    icon: '12',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Invite a viewer or coder to work on the original canvas. Review the role and any seat price before confirming.
          Share codes make independent copies instead; editing a copy does not update the original.
        </p>
        <Screenshot
          src="/guide/19-share-modal.png"
          alt="Share canvas modal"
          caption="Generate share codes so collaborators can clone and work on your canvas"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Collaboration Features</h3>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Presence Avatars:</strong> See who's currently viewing the canvas.
          </li>
          <li>
            <strong>Live Cursors:</strong> Watch other researchers' cursors move in real time.
          </li>
          <li>
            <strong>Shared changes:</strong> Updates use a live connection. Check the saved/connection status before
            closing; a lost connection is not proof that everyone received a change.
          </li>
          <li>
            <strong>Intercoder Reliability:</strong> Run Cohen's Kappa with one click (Team plan).
          </li>
          <li>
            <strong>Share Codes:</strong> Give someone a starting copy, not permission to edit your original canvas.
          </li>
        </ul>
        <ProTip>
          Run intercoder reliability (Kappa) after independent coding sessions to measure agreement between researchers.
        </ProTip>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">
          Documents, Audio and Coder Training
        </h3>
        <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">
          All three open from the canvas <strong>Tools</strong> menu, under <em>Sources &amp; training</em>.
        </p>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Documents &amp; images:</strong> upload a PDF or a PNG, JPEG, GIF or WebP image (up to 20 MB), draw
            a rectangle over part of a page, and apply a code from your codebook. Regions can be re-coded, annotated,
            resized or deleted, and can also be placed by typing their position. Uploading needs a Student, Pro or Team
            plan.
          </li>
          <li>
            <strong>Transcribe audio:</strong> upload an MP3, WAV, M4A, MP4, OGG, WEBM or FLAC recording (up to 25 MB)
            and add the timestamped result to the canvas as a transcript. Transcription uses OpenAI Whisper on your own
            OpenAI account, and OpenAI bills you directly at its current provider price. No plan includes transcription
            minutes. The first time you try, a short guide walks you through creating and connecting your key. Uploading
            needs a Student, Pro or Team plan. On a shared canvas, collaborators use their own key, or the owner&apos;s
            if the owner has switched on &ldquo;Let collaborators transcribe with my key&rdquo; under Account → AI.
          </li>
          <li>
            <strong>Coder training:</strong> the canvas owner writes an exercise by coding a transcript as an answer
            key. Collaborators code the same transcript and are scored with Cohen's Kappa; the answer key is shown only
            once they reach the pass mark.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'shortcuts',
    title: 'Keyboard Shortcuts',
    icon: '13',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Power users love keyboard shortcuts. QualCanvas has 20+ shortcuts that are fully customizable.
        </p>
        <Screenshot
          src="/guide/23-command-palette.png"
          alt="Command palette"
          caption="Press Ctrl+K to open the Command Palette and search any action, code, or transcript"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Essential Shortcuts</h3>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300 font-mono">
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">Ctrl+K</kbd>: Command Palette
            (search any action)
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">Ctrl+Z</kbd>: Undo
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">Ctrl+Shift+Z</kbd>: Redo
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">F</kbd>: Fit view (show all
            nodes)
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">?</kbd>: Show all keyboard
            shortcuts
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">Delete</kbd>: Delete selected
            nodes
          </li>
          <li>
            <kbd className="bg-gray-100 dark:bg-gray-700 px-1.5 py-0.5 rounded text-xs">Alt+Drag</kbd>: Duplicate a node
          </li>
        </ul>
        <ProTip>
          Press ? on the canvas to see all shortcuts. Every shortcut can be remapped in the shortcuts modal.
        </ProTip>
      </>
    ),
  },
  {
    id: 'billing',
    title: 'Account & Billing',
    icon: '14',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          QualCanvas offers four self-service plans: Free, Student (${PUBLISHED_PRICES_USD.student.monthly}/mo), Pro ($
          {PUBLISHED_PRICES_USD.pro.monthly}/mo, one person), and Team (${PUBLISHED_PRICES_USD.team.monthly}/mo per
          seat). Pro is for one researcher: you code, and viewers are free. Team has a seat for you and one for each
          coder; viewers are free there too. Upgrade anytime from the Pricing page or Account settings, and manage seats
          under Account → Seats.
        </p>
        <p className="mt-3 text-gray-600 dark:text-gray-300 leading-relaxed">
          Institutions have a separate option with custom pricing. Check the{' '}
          <Link to="/pricing" className="text-brand-700 underline dark:text-brand-300">
            current pricing page
          </Link>{' '}
          for the full limits and annual total before choosing a paid plan.
        </p>
        <Screenshot
          src="/guide/20-pricing-current-20261007.png"
          alt="Current monthly pricing plans"
          caption="Monthly Free, Student, Pro and Team prices, plus the custom Institutions option"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Plan Comparison</h3>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Free:</strong> 2 canvases, 5 transcripts, 10 codes, and 4 analysis tools.
          </li>
          <li>
            <strong>Student (${PUBLISHED_PRICES_USD.student.monthly}/mo):</strong> Verified academic email. 5 canvases,
            all 13 analysis tools, auto-code, ethics + cases.
          </li>
          <li>
            <strong>Pro (${PUBLISHED_PRICES_USD.pro.monthly}/mo):</strong> One coder (you) and unlimited free viewers.
            Unlimited canvases, transcripts and codes, all 13 analysis tools, AI features, ethics panel, 5 share codes.
            Inviting a coder offers the upgrade to Team, with the cost shown before anything is charged.
          </li>
          <li>
            <strong>Team (${PUBLISHED_PRICES_USD.team.monthly}/mo per seat):</strong> Everything in Pro, plus a paid
            seat for each coder, unlimited shares, intercoder reliability and team management.
          </li>
        </ul>
        <ProTip>
          Students get the dedicated Student plan at ${PUBLISHED_PRICES_USD.student.monthly}/mo with a verified academic
          email; faculty and staff get 40% off Pro and Team automatically at checkout. Annual savings vary by plan;
          compare the total yearly charge on the pricing page alongside the monthly rate.
        </ProTip>
      </>
    ),
  },
  {
    id: 'mobile',
    title: 'Mobile & Accessibility',
    icon: '15',
    content: (
      <>
        <p className="text-gray-600 dark:text-gray-300 leading-relaxed">
          Use a desktop, tablet or phone browser. On small screens, menus and the code navigator collapse to leave more
          room for your transcript. You can reopen the navigator when you need it.
        </p>
        <Screenshot
          src="/guide/25-dark-mode.png"
          alt="Dark mode canvas"
          caption="Full dark mode support. Toggle via the moon/sun icon in the header"
        />
        <Screenshot
          src="/guide/24-mobile-canvas.png"
          alt="Mobile canvas view"
          caption="Responsive design on a 375px mobile viewport"
        />
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mt-6 mb-2">Accessibility Features</h3>
        <ul className="space-y-1 text-sm text-gray-600 dark:text-gray-300">
          <li>
            <strong>Dark Mode:</strong> Toggle via the moon icon in the header. Follows system preference on first
            visit.
          </li>
          <li>
            <strong>Responsive Layout:</strong> Toolbar collapses into dropdown menus on small screens.
          </li>
          <li>
            <strong>Touch Gestures:</strong> Pinch to zoom, swipe to pan on touch devices.
          </li>
          <li>
            <strong>Keyboard Navigation:</strong> Use Tab to move between controls and Enter to activate a focused
            button. If you cannot reach a control, email support with the page and browser you use.
          </li>
          <li>
            <strong>Offline Mode:</strong> A previously loaded canvas may be available from this browser&apos;s cache.
            Offline changes are not saved; reconnect and check the saved status before closing your work.
          </li>
        </ul>
        <ProTip>
          If your browser offers Install, you can add a shortcut that opens QualCanvas in its own window. It remains the
          web app and still needs a connection to save changes.
        </ProTip>
      </>
    ),
  },
];

export default function GuidePage() {
  const [activeSection, setActiveSection] = useState('getting-started');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const contentsButton = useRef<HTMLButtonElement>(null);
  usePageMeta(
    'Guide | QualCanvas',
    'Complete guide to QualCanvas: transcripts, coding, analysis tools, AI features, collaboration, and more.',
  );

  // Track scroll position to highlight active section
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id);
          }
        }
      },
      { rootMargin: '-20% 0px -60% 0px' },
    );

    SECTIONS.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setSidebarOpen(false);
      contentsButton.current?.focus();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [sidebarOpen]);

  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      // A long guide with lazy images needs a stable destination, not an
      // animation whose target moves as images enter the loading threshold.
      behavior: 'instant',
      block: 'start',
    });
    document.getElementById(`guide-heading-${id}`)?.focus({ preventScroll: true });
    setSidebarOpen(false);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      <a
        href="#guide-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-white focus:p-3 focus:text-gray-900"
      >
        Skip to guide
      </a>
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
        {isQcWalkEaseEnabled() ? (
          <div className="mx-auto flex max-w-7xl flex-nowrap items-center justify-between gap-2 px-3 py-2 sm:px-4 sm:py-3">
            <div className="flex min-w-0 items-center gap-2 sm:gap-4">
              <Link
                to="/"
                className="inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-1 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
              >
                &larr; Home
              </Link>
              <h1 className="truncate text-base sm:text-lg font-bold text-gray-900 dark:text-white">
                QualCanvas Guide
              </h1>
            </div>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <Link
                to="/pricing"
                className="hidden sm:inline-flex min-h-[44px] items-center px-2 text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
              >
                Pricing
              </Link>
              <Link
                to="/login?mode=register"
                className="btn-primary inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap px-3.5 py-2 text-sm"
              >
                Get Started
              </Link>
              {/* Mobile sidebar toggle */}
              <button
                ref={contentsButton}
                type="button"
                aria-label="Guide contents"
                aria-expanded={sidebarOpen}
                aria-controls="guide-contents"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="lg:hidden flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                </svg>
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-4">
              <Link
                to="/"
                className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
              >
                &larr; Home
              </Link>
              <h1 className="text-lg font-bold text-gray-900 dark:text-white">QualCanvas Guide</h1>
            </div>
            <div className="flex items-center gap-3">
              <Link
                to="/pricing"
                className="text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
              >
                Pricing
              </Link>
              <Link to="/login?mode=register" className="btn-primary px-4 py-1.5 text-sm">
                Get Started
              </Link>
              {/* Mobile sidebar toggle */}
              <button
                ref={contentsButton}
                type="button"
                aria-label="Guide contents"
                aria-expanded={sidebarOpen}
                aria-controls="guide-contents"
                onClick={() => setSidebarOpen(!sidebarOpen)}
                className="lg:hidden rounded-lg p-2 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                </svg>
              </button>
            </div>
          </div>
        )}
      </header>

      <div className="mx-auto max-w-7xl flex">
        {/* Sidebar Navigation */}
        <nav
          id="guide-contents"
          aria-label="Guide contents"
          className={`${sidebarOpen ? 'block' : 'hidden'} lg:block fixed lg:sticky top-[6.5rem] sm:top-14 z-30 w-64 shrink-0 overflow-y-auto border-r border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 h-[calc(100vh-6.5rem)] sm:h-[calc(100vh-3.5rem)]`}
        >
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-600 dark:text-gray-300">
            Contents
          </p>
          <ul className="space-y-0.5">
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <button
                  onClick={() => scrollTo(s.id)}
                  className={`w-full min-h-[44px] flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                    activeSection === s.id
                      ? 'bg-brand-50 text-brand-700 font-medium dark:bg-brand-900/30 dark:text-brand-300'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-gray-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold ${
                      activeSection === s.id
                        ? 'bg-brand-700 text-white'
                        : 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
                    }`}
                  >
                    {s.icon}
                  </span>
                  {s.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {/* Mobile overlay */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-20 bg-black/30 lg:hidden" onClick={() => setSidebarOpen(false)} />
        )}

        {/* Main Content */}
        <main id="guide-main" tabIndex={-1} className="min-w-0 flex-1 px-6 py-10 lg:px-12 max-w-4xl">
          {/* Hero */}
          <div className="mb-10">
            <h2 className="text-3xl font-bold text-gray-900 dark:text-white mb-3">Complete Guide to QualCanvas</h2>
            <p className="text-lg text-gray-500 dark:text-gray-400 leading-relaxed max-w-2xl">
              Start with one short practice paragraph. Then use the sections below when you need them; you do not have
              to learn every tool before you begin.
            </p>
          </div>

          {import.meta.env.VITE_GUIDE_QUICK_JUMP_ENABLED === 'true' && (
            <details
              data-testid="guide-quick-jump"
              className="mb-10 rounded-xl border border-gray-200 bg-gray-50/80 p-4 dark:border-gray-700 dark:bg-gray-800/60"
            >
              <summary className="min-h-[44px] flex cursor-pointer items-center justify-between text-base font-semibold text-gray-900 dark:text-white">
                <span>Jump to a section ({SECTIONS.length} topics)</span>
                <span aria-hidden="true" className="text-sm font-normal text-gray-500 dark:text-gray-400">
                  Show / hide
                </span>
              </summary>
              <nav aria-label="Quick-jump sections" className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => scrollTo(s.id)}
                    className="min-h-[44px] flex items-center gap-2.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left text-sm font-medium text-gray-800 hover:border-brand-400 hover:text-brand-700 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:border-brand-500"
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-brand-100 text-xs font-bold text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"
                    >
                      {s.icon}
                    </span>
                    <span>{s.title}</span>
                  </button>
                ))}
              </nav>
            </details>
          )}

          {/* Sections */}
          {SECTIONS.map((section) => (
            <section key={section.id} id={section.id} className="mb-16 scroll-mt-32 sm:scroll-mt-20">
              <h2
                id={`guide-heading-${section.id}`}
                tabIndex={-1}
                className="text-2xl font-bold text-gray-900 dark:text-white mb-4 pb-2 border-b border-gray-200 dark:border-gray-700 focus:outline-brand-500"
              >
                {section.title}
              </h2>
              {section.content}
            </section>
          ))}

          <section
            aria-labelledby="guide-account-help-heading"
            className="mb-10 rounded-xl border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800/40"
          >
            <h2 id="guide-account-help-heading" className="text-xl font-semibold text-gray-900 dark:text-white">
              Account, billing &amp; printing help pages
            </h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 text-sm">
              <li>
                <a
                  href="/help/forgotten-password.html"
                  className="inline-flex min-h-[44px] items-center font-medium text-brand-700 underline dark:text-brand-300"
                >
                  Reset a forgotten password
                </a>
              </li>
              <li>
                <a
                  href="/help/cancel.html"
                  className="inline-flex min-h-[44px] items-center font-medium text-brand-700 underline dark:text-brand-300"
                >
                  Cancel your subscription
                </a>
              </li>
              <li>
                <a
                  href="/help/export-account.html"
                  className="inline-flex min-h-[44px] items-center font-medium text-brand-700 underline dark:text-brand-300"
                >
                  Export your account data (JSON)
                </a>
              </li>
              <li>
                <a
                  href="/help/print.html"
                  className="inline-flex min-h-[44px] items-center font-medium text-brand-700 underline dark:text-brand-300"
                >
                  Print a report
                </a>
              </li>
            </ul>
          </section>

          <section
            aria-labelledby="guide-support-heading"
            className="rounded-xl border border-brand-200 bg-brand-50 p-6 dark:border-brand-800 dark:bg-brand-900/20"
          >
            <h2 id="guide-support-heading" className="text-xl font-semibold text-gray-900 dark:text-white">
              Need a hand?
            </h2>
            <p className="mt-3 text-sm leading-6 text-gray-700 dark:text-gray-300">
              We can help with setup, import formats, a workflow that fits your research, or a feature request. Email
              us; we reply within two business days, in writing. No call is needed.
            </p>
            <p className="mt-3 text-sm leading-6 text-gray-700 dark:text-gray-300">
              Please do not email participant data or transcripts. Describe the task and file format, or use a small
              made-up example. We will suggest a safe way to use the authenticated in-app import.
            </p>
            <a
              href="mailto:support@qualcanvas.com?subject=QualCanvas%20setup%20help"
              className="mt-3 inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-700 underline dark:text-brand-300"
            >
              Email us for setup help
            </a>
          </section>

          {/* CTA */}
          <div className="mt-16 mb-8 rounded-2xl bg-gradient-to-br from-brand-50 to-blue-50 dark:from-brand-900/20 dark:to-blue-900/20 p-8 text-center border border-brand-200 dark:border-brand-800">
            <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Ready to start coding?</h3>
            <p className="text-gray-600 dark:text-gray-300 mb-5">
              Create your free account and begin analyzing qualitative data in minutes.
            </p>
            <Link
              to="/login?mode=register"
              className="btn-primary inline-flex min-h-[44px] items-center justify-center px-6 py-2.5 text-sm"
            >
              Create Free Account
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
}
