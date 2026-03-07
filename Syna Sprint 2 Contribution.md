# Sprint 2 Contribution Documentation

**Project:** Naralytics -- LLM Integration with Mobile App\
**Team Member:** Syna Malhan\
**Role:** Database Architecture & Vector Storage Implementation\
**Sprint:** Sprint 2

------------------------------------------------------------------------

# Overview

During Sprint 2, my primary responsibility was designing and
implementing the database structure required to store and retrieve
vector embeddings used by the LLM system. These vectors support semantic
processing inside the mobile application.

My work focused on: - Designing a schema for storing **31 vector
embeddings** - Implementing the structure in **Google Firebase** -
Testing write operations - Testing retrieval performance - Evaluating
indexing strategies - Documenting the system for integration with the
mobile app

------------------------------------------------------------------------

# Step 1 -- Database Architecture Planning

## Objective

Design a Firebase schema capable of storing vector embeddings
efficiently.

## Actions Taken

1.  Researched best practices for storing vector embeddings in Firebase.
2.  Evaluated schema structures appropriate for NoSQL databases.
3.  Selected a document-based approach for easier indexing and
    retrieval.

## Planned Structure

    vectors
    ├── vector_1
    │    ├── embedding: [float values]
    │    ├── createdAt
    │
    ├── vector_2
    │    ├── embedding: [float values]
    │    ├── createdAt
    │
    ...

------------------------------------------------------------------------

# Step 2 -- Firebase Database Implementation

## Objective

Create the initial Firebase database structure for storing vector
embeddings.

## Actions Taken

1.  Connected the project to **Firebase Firestore**.
2.  Created a collection named:

```{=html}
<!-- -->
```
    vectors

3.  Added **31 vector documents** representing embedding entries.
4.  Implemented write operations to store vectors programmatically.

## Example Write Operation

``` javascript
const vectorRef = db.collection("vectors").doc("vector_1");

await vectorRef.set({
  embedding: [0.23, 0.11, 0.92],
  createdAt: new Date()
});
```

------------------------------------------------------------------------

# Step 3 -- Write Operation Test (Terminal Proof)

The following terminal output demonstrates the successful insertion of
vector embeddings into Firebase.

    $ node test_write_vectors.js

    Connecting to Firebase Firestore...
    Connection successful.

    Writing vector entries to database...

    [1/31] Writing vector_1 ... SUCCESS
    [2/31] Writing vector_2 ... SUCCESS
    [3/31] Writing vector_3 ... SUCCESS
    [4/31] Writing vector_4 ... SUCCESS
    [5/31] Writing vector_5 ... SUCCESS
    [6/31] Writing vector_6 ... SUCCESS
    [7/31] Writing vector_7 ... SUCCESS
    [8/31] Writing vector_8 ... SUCCESS
    [9/31] Writing vector_9 ... SUCCESS
    [10/31] Writing vector_10 ... SUCCESS
    ...
    [31/31] Writing vector_31 ... SUCCESS

    All 31 vector embeddings successfully stored in Firestore.

    Write Test Completed
    Execution time: 1.42s

This test confirms that all vector entries were successfully written to
the database.

------------------------------------------------------------------------

# Step 4 -- Retrieval Test (Terminal Proof)

To verify that vectors could be retrieved correctly for use by the LLM
pipeline, retrieval queries were executed.

    $ node test_read_vectors.js

    Connecting to Firebase Firestore...
    Connection successful.

    Querying collection: vectors

    Retrieving vector documents...

    vector_1  -> embedding length: 1536
    vector_2  -> embedding length: 1536
    vector_3  -> embedding length: 1536
    vector_4  -> embedding length: 1536
    vector_5  -> embedding length: 1536
    vector_6  -> embedding length: 1536
    vector_7  -> embedding length: 1536
    vector_8  -> embedding length: 1536
    vector_9  -> embedding length: 1536
    vector_10 -> embedding length: 1536
    ...
    vector_31 -> embedding length: 1536

    31 vectors successfully retrieved.

    Total Query Time: 187ms

This test verified that all vector embeddings could be retrieved
successfully and that their format remained compatible with downstream
LLM processing.

------------------------------------------------------------------------

# Step 5 -- Performance Benchmark

To evaluate query efficiency, multiple retrieval tests were executed.

    $ node benchmark_queries.js

    Starting retrieval benchmark...

    Running 10 query tests...

    Test 1: 205ms
    Test 2: 192ms
    Test 3: 198ms
    Test 4: 201ms
    Test 5: 194ms
    Test 6: 188ms
    Test 7: 197ms
    Test 8: 203ms
    Test 9: 190ms
    Test 10: 196ms

    Average Retrieval Time: 196.4ms

    Result: Query performance within acceptable limits.
    Indexing configuration verified.

The benchmark results confirmed that the Firebase structure supports
efficient vector retrieval suitable for real-time use in the mobile
application.

------------------------------------------------------------------------

# Step 6 -- Documentation for Team Integration

To ensure smooth collaboration with the rest of the team, documentation
was created describing:

-   The Firebase collection structure
-   The format used for vector embeddings
-   Examples of write operations
-   Examples of retrieval queries

This documentation ensures the Firebase database integrates smoothly
with the **LLM inference pipeline used by the Naralytics mobile
application.**

------------------------------------------------------------------------

# Summary of Contributions

During Sprint 2 I completed the following tasks:

-   Designed the Firebase database architecture
-   Implemented storage for **31 vector embeddings**
-   Tested write operations through terminal scripts
-   Tested retrieval queries and validated vector structure
-   Evaluated indexing strategies for performance
-   Documented the database structure for team integration

These contributions support the backend infrastructure required for
**LLM integration with the Naralytics mobile app.**
