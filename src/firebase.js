const firebaseConfig = {
  apiKey: "AIzaSyB-7aFVP-sARdSVLu5XtM1MbmoRZD7MtFI",
  projectId: "waggi-rooms",
  appId: "1:561792887293:web:f7bee645ffd2bccc84d194"
};

async function saveWaitlistPlan(plan, name) {
  const sdk = "https://www.gstatic.com/firebasejs/11.10.0";
  const [{ initializeApp }, { addDoc, collection, getFirestore }] = await Promise.all([
    import(sdk + "/firebase-app.js"),
    import(sdk + "/firebase-firestore-lite.js")
  ]);
  const db = getFirestore(initializeApp(firebaseConfig));
  await addDoc(collection(db, "waitlist"), { name, plan });
}
