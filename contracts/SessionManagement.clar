(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-SESSION-ID u101)
(define-constant ERR-INVALID-HASH u102)
(define-constant ERR-SESSION-NOT-FOUND u103)
(define-constant ERR-SESSION-ACTIVE u104)
(define-constant ERR-SESSION-INACTIVE u105)
(define-constant ERR-COUNSELOR-NOT-CERTIFIED u106)
(define-constant ERR-USER-NOT-REGISTERED u107)
(define-constant ERR-INVALID-TIMESTAMP u108)
(define-constant ERR-INVALID-COUNSELOR u109)
(define-constant ERR-INACTIVE-SESSION u110)

(define-data-var session-counter uint u0)
(define-data-var max-sessions uint u10000)
(define-data-var authority-contract (optional principal) none)

(define-map sessions
  { session-id: uint }
  { caller: principal, counselor: principal, session-hash: (buff 32), start-time: uint, end-time: (optional uint), status: (string-ascii 20) })

(define-map session-feedback
  { session-id: uint }
  { feedback-hash: (buff 32), submitted-by: principal, timestamp: uint })

(define-read-only (get-session (session-id uint))
  (map-get? sessions { session-id: session-id }))

(define-read-only (get-session-feedback (session-id uint))
  (map-get? session-feedback { session-id: session-id }))

(define-read-only (get-session-count)
  (ok (var-get session-counter)))

(define-private (validate-hash (hash (buff 32)))
  (if (> (len hash) u0) (ok true) (err ERR-INVALID-HASH)))

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height) (ok true) (err ERR-INVALID-TIMESTAMP)))

(define-private (validate-principal (p principal))
  (if (not (is-eq p 'SP000000000000000000002Q6VF78)) (ok true) (err ERR-NOT-AUTHORIZED)))

(define-private (is-user-registered (user principal))
  (is-some (contract-call? .UserRegistry get-user user)))

(define-private (is-counselor-certified (counselor principal))
  (is-some (contract-call? .CounselorCertification get-certification counselor)))

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (try! (validate-principal contract-principal))
    (asserts! (is-none (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set authority-contract (some contract-principal))
    (ok true)))

(define-public (set-max-sessions (new-max uint))
  (begin
    (asserts! (> new-max u0) (err ERR-INVALID-SESSION-ID))
    (asserts! (is-some (var-get authority-contract)) (err ERR-NOT-AUTHORIZED))
    (var-set max-sessions new-max)
    (ok true)))

(define-public (start-session (caller principal) (counselor principal) (session-hash (buff 32)))
  (let
    ((session-id (var-get session-counter))
     (authority (var-get authority-contract)))
    (asserts! (< session-id (var-get max-sessions)) (err ERR-INVALID-SESSION-ID))
    (try! (validate-hash session-hash))
    (asserts! (is-user-registered caller) (err ERR-USER-NOT-REGISTERED))
    (asserts! (is-counselor-certified counselor) (err ERR-COUNSELOR-NOT-CERTIFIED))
    (asserts! (not (is-eq caller counselor)) (err ERR-INVALID-COUNSELOR))
    (asserts! (is-some authority) (err ERR-NOT-AUTHORIZED))
    (map-set sessions
      { session-id: session-id }
      { caller: caller, counselor: counselor, session-hash: session-hash, start-time: block-height, end-time: none, status: "active" })
    (var-set session-counter (+ session-id u1))
    (print { event: "session-started", id: session-id, caller: caller, counselor: counselor })
    (ok session-id)))

(define-public (end-session (session-id uint))
  (let
    ((session (unwrap! (map-get? sessions { session-id: session-id }) (err ERR-SESSION-NOT-FOUND))))
    (asserts! (is-eq (get status session) "active") (err ERR-SESSION-INACTIVE))
    (asserts! (or (is-eq tx-sender (get counselor session)) (is-eq tx-sender (get caller session))) (err ERR-NOT-AUTHORIZED))
    (map-set sessions
      { session-id: session-id }
      (merge session { end-time: (some block-height), status: "completed" }))
    (try! (contract-call? .RecordStorage store-record session-id (get caller session) (get counselor session) block-height))
    (try! (contract-call? .IncentiveToken reward-counselor (get counselor session)))
    (print { event: "session-ended", id: session-id })
    (ok true)))

(define-public (submit-feedback (session-id uint) (feedback-hash (buff 32)))
  (let
    ((session (unwrap! (map-get? sessions { session-id: session-id }) (err ERR-SESSION-NOT-FOUND))))
    (asserts! (is-eq (get status session) "completed") (err ERR-SESSION-ACTIVE))
    (asserts! (is-eq tx-sender (get caller session)) (err ERR-NOT-AUTHORIZED))
    (try! (validate-hash feedback-hash))
    (map-set session-feedback
      { session-id: session-id }
      { feedback-hash: feedback-hash, submitted-by: tx-sender, timestamp: block-height })
    (print { event: "feedback-submitted", id: session-id, submitter: tx-sender })
    (ok true)))