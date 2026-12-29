# FreeByrd: how to test it yourself

This guide walks you through the app three ways: as a laundromat owner, as a customer, and with the Virtual GM doing the work. Allow about 40 minutes. You can stop after any part.

Site: https://byrdview.onrender.com

## Before you start

**Most things outside the app are still simulated.** Card readers, machines, the door lock, text messages and payments are not connected. The camera can be real: Rhombus sends signed deliveries over a webhook. So during this test:

- No text or email is ever sent. Where a text would go out, the app writes it down and says "not sent".
- No door opens. The app records a door request and says "The lock did not move."
- No money moves. A refund is a request on record, never a payment.
- Camera deliveries from Rhombus are real reports on the desk. Nothing about them is verified, and no action runs.
- Nothing is called "fixed" or "verified". You will see that wording everywhere. It is deliberate: the app never claims an outcome it cannot prove.

**What you need**

- A computer browser for the owner side.
- A second tab (or your phone) for the customer side.
- Made-up details are fine. Use a made-up mobile number such as 512-555-0142. Nothing is sent to it.
- A password of 12 or more characters. Write it down. There is no "forgot password" yet.

**Words you will see**

- **Now** is the owner's home page.
- **Virtual GM** is the assistant that watches the store, proposes what to do, and follows up. Its own page is the menu item named **FreeByrd**. Some notes label it "Virtual manager". It is the same thing.
- **Needs you** means the app is waiting for an owner decision.

---

## Part 1. Owner: open your business and your store (5 minutes)

1. Go to https://byrdview.onrender.com/register.
2. Fill in **Your name**, **Business name**, **Email**, and **Password**. Press **Create the operator**.
3. On "Open the store.", fill in **Store name**, **City**, and **Store address**. Choose **The hours setting says open**. Enter `10` for **Refund ceiling in dollars**. Tick **Card readers and the door are not connected. The camera connects later through its webhook**. Press **Open the store**.
4. You land on **Readiness**. Press **Open the store**.
   - You should see: "You opened this store. The providers are the mocks. A lock has not moved and no money has been sent."
5. Click **Now** in the menu.
   - You should see: a "Virtual GM · Daily brief" with five headings (Needs you, I handled it, You should know, I'm watching, Normal), and a list of five machines (Washer 1–3, Dryer 1–2). The store is quiet because nothing has happened yet.
6. Optional: click **Questions**. Under "Meeting 1", type an answer for **Q21 Prices**, **Q22 Amenities** and **Q23 How to use a machine**, and press the Save button for each. Customers see these answers.

---

## Part 2. Customer: first visit and a problem report (5 minutes)

1. On **Now**, find the link **Customer help page**. Open it in a new tab, or copy the address to your phone. This is the page a customer reaches from a sign in the store.
2. Under "Tell us who you are", enter a **Name** and a **Mobile number**. Press **Register**.
   - You should see: an "Answers" section and a report form. A first visit asks for no code.
3. Press **What are the hours?** to see an answer.
4. Report a problem:
   - **Machine**: pick `Washer 2`.
   - **What happened**: pick **My card was charged and it did not start**.
   - **What you saw**: type a sentence.
   - Press **Send to the store**.
5. You should see a page titled "Your report". It lists the issue, the next step, and lines such as "Verified fact", "Remedy" and "Closure".
   - Look for: "We have this. Nothing is verified yet."

Leave this tab open. You will come back to it.

---

## Part 3. Customer Service: ask the Virtual GM and record a refund request (5 minutes)

Go back to the owner tab. In real life this desk belongs to a customer service person. Today you play that role too.

1. Click **Customer service** in the menu.
   - You should see: one card with your customer's name and the last four digits of their number.
2. Press **Ask the Virtual GM**.
   - You should see: an answer that starts "The Virtual GM answered from the record." It counts the faults on that machine and this customer's reports, then gives a recommendation such as "record a refund request of up to $10". It ends "No refund was posted. Nobody was sent. Nothing is verified."
3. In **Refund amount in dollars** type `4`. In **Why this refund is requested** type a reason. Press **Record a refund request**.
   - You should see: "Mock refund API accepted the request. No money was sent. A person still submits it in the laundry portal. Submission is a separate record and needs an approval first."
4. Press **Record that it was submitted**.
   - You should see: "Approval is required before submission. No money was sent." Customer Service cannot skip the owner.
5. In **Message to the customer**, type a short note. Press **Send to the customer**.
6. Switch to the customer tab and refresh it. Your note is on the customer's report.

---

## Part 4. Owner: approve the refund (3 minutes)

1. In the owner tab, click **Now**.
   - You should see: a card marked "Needs you" for "Card taken, cycle did not start · Washer 2". Near the bottom it shows the request: "Customer Service: Refund request of $4.00 …".
2. Press **I will credit them in the payment system**.
   - You should see a new line on the card: "Owner: You will credit them in the payment system. No money was sent from here …".
3. Click **Customer service**. The card now reads "The owner approved." Press **Record that it was submitted**.
4. Switch to the customer tab and refresh.
   - You should see: "Your refund request was submitted. No money has been sent."

That is the full money path: customer reports, Customer Service requests, owner approves, a person records it as submitted, the customer is told. No step claims money moved.

---

## Part 5. Virtual GM: it watches, proposes, and follows up (10 minutes)

A real store produces machine signals all day. Here a script produces them.

1. Click **Integrations**. Under "Simulated store", press **Turn the simulated store on**.
   - You should see: "The simulated store is on" and a count of scripted machine signals. This plays two weeks of machine history.
2. Click **Now**. Press **Write the brief now**.
   - You should see, under "Needs you": "Proposal waiting for your decision: … is failing more often." (The script picks the machine, often Washer 1.)
   - You will also see scripted machine events. The script does not invent camera events. Camera events come only from Rhombus.
3. Scroll to the card "… is failing more often". Read it. It says what happened, why it matters (how many times the machine was down this week against last week), and what the Virtual GM recommends.
4. You have three choices: **Agree: technician and parts order**, **Keep watching**, or **Decline**. Press **Agree: technician and parts order**.
   - You should see: the card heading changes to "Action recorded · verification pending", and a note that the Virtual GM assigned the work to you: "Accept within 60 minutes or it comes back to the owner. Nobody was sent."
5. Press **Accept this work**.
   - You should see: "The owner accepted on … Accepting is not a repair."
6. In **What you did (optional)** type something like `Cleared the drain hose`. Press **Mark the work done**.
   - You should see: "That is a claim, not a verified repair." and "Evidence check waiting. The Virtual GM is waiting for machine evidence. No new report is not proof."
7. Now let a day pass. Click **Integrations** and press **Play the next 24 hours now**.
   - You should see: "Played. Machine signals: … All simulated."
8. Click **Now** and find the same card. If the button **Check the evidence now** is showing, press it.
   - You should see: "Evidence check passed. Evidence on record: … completed cycles after the work was marked done, and no fault. The evidence is simulated. No real machine was checked."
   - The report stays open. Closing it is your decision: type a reason next to **Take it off this desk** and press it.

What this shows: the Virtual GM does not stop at "someone said it's done". It waits for evidence, and if the machine had failed again it would have come back to you.

---

## Part 6. Virtual GM: let it act for you (10 minutes)

By default the Virtual GM only proposes. You can give it permission to act.

### 6a. Give permission

1. Click **Decisions**.
2. Tick **I have reviewed this escalation list.**
3. Tick **Let the Virtual GM act on a new proposal…**
4. Press **Save decisions**.
   - You should see: "Saved. …"
   - If you tick only the second box, the app refuses: "Acting stays off until the escalation list is reviewed."

### 6b. A customer cannot get in

1. In the customer tab, go back to the customer help page (the link from Part 2).
2. Under **What happened**, pick **I cannot get in**. Type a sentence. Press **Send to the store**.
3. In the owner tab, click **Customer service**. Find the "Cannot get in" card and press **Check the door**.
   - You should see: "The Virtual GM requested the door because you allowed it. The mock accepted the request. The lock did not move. No person was verified, and no refund applies."
4. Refresh the customer tab.
   - You should see: "The door request was accepted. The lock did not move. No text was sent."

With a real lock connected, this is the step where the door would open. Today it records the request and says plainly that the lock did not move.

### 6c. A second store where the Virtual GM handles a failing machine on its own

1. Click **Add a store** at the top. Fill in the form as in Part 1 and press **Open the store**.
2. In the **Store** selector at the top, choose the new store.
3. Click **Decisions**. Tick both boxes as in 6a. Press **Save decisions**.
4. Click **Integrations**. Press **Turn the simulated store on**.
5. Click **Now**. Press **Write the brief now**.
   - You should see, under "I handled it": "Acted under your permission: … is failing more often. Nobody was sent and nothing is verified." and "Assigned to the owner: …".
   - Under "Needs you": "Nothing."

Compare this with Part 5. Same problem, but this time it did not wait for you. It agreed, assigned the work, and told you in the brief.

---

## Part 7. Returning customer (3 minutes)

1. In the customer tab, open the customer help page of your first store (the link from Part 2). If you lost it: choose your first store in the **Store** selector, click **Now**, then **Customer help page**. Press **This is not me**.
2. Enter the same name and mobile number as before. Press **Register**.
3. The page shows "Use the test code" with the code already filled in. A real visit would get this code by text. No text is sent in this test. Press **Continue**.
   - You should see: "Welcome back, …".
4. Press **Check me at the door**.
   - You should see: "Recognized at the door check. The lock did not move."

---

## Part 8. Other pages worth a look

- **FreeByrd** (menu): the Virtual GM's own desk. It lists what it can and cannot watch, and the work it is following.
- **Open work**: every open matter as one work order, grouped as Access, Help, Report, Remedy and Follow-through.
- **Activity**: the audit trail. Every click and event, with who did it. Press **Download as a spreadsheet file** to export it.
- **Integrations**, lower on the page: "Simulated texts and emails" shows every message that would have gone out, each marked "Not sent".
- **Locations**: add a machine, take one out of service, put it back, or retire it. Each change asks for a reason and keeps it.
- **People**: add a person and choose their desks (Owner, Virtual GM, Customer Service). The password appears once on the page. No email is sent, so copy it before you leave the page.
- **Scorecard**: one weekly question, "how often did you check behind FreeByrd?" It records your answer. It does not calculate hours saved.

---

## What is not in this version

- Real devices and services: card readers, machines, the door lock, text, email and payments are still simulated. The camera can send real signed deliveries over its webhook.
- Wash-dry-fold orders.
- Editing a store's name or address after it is opened.
- Password reset.

## If something looks wrong

- "Too many attempts": the site allows 8 sign-ins or registrations in 10 minutes from one connection. Wait a few minutes.
- A page looks out of date: refresh it.
- You are looking at the wrong store: check the **Store** selector at the top.
- Signed out by accident: go to https://byrdview.onrender.com/sign-in.

## What we would like to hear back

1. Was there any moment you could not tell what to do next? Which page?
2. Did the Virtual GM's proposal in Part 5 read like something a good manager would say? What was missing?
3. In Part 6, would you be comfortable letting it act? What would you want it never to do without you?
4. The app refuses to say "fixed", "sent" or "verified" unless it can prove it. Did that build trust, or did it read as too cautious?
5. What is the first thing you would want it to do with a real device connected?
